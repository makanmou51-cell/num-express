import "server-only";
import { prisma } from "@/lib/db";
import {
  smm,
  BoostProviderError,
  normalizeStatus,
  activeBoostProvider,
  boostProviderInfo,
  providerOf,
} from "@/lib/boost/provider";
import { verifierLien } from "@/lib/boost/lien";
import { findTier, boostPriceXof } from "@/lib/boost/catalog";
import { applyWalletTx, InsufficientFundsError } from "@/lib/wallet";
import { pushToUser } from "@/lib/push";
import type { BoostOrder } from "@/generated/prisma/client";

export class BoostError extends Error {
  code: "INVALID" | "FUNDS" | "PROVIDER" | "UNAVAILABLE";
  constructor(code: BoostError["code"], message: string) {
    super(message);
    this.name = "BoostError";
    this.code = code;
  }
}

const TERMINAL = ["COMPLETED", "PARTIAL", "CANCELED", "FAILED", "REFUNDED"];

/* Au-dela de ce delai SANS LA MOINDRE LIVRAISON, on considere la commande
   morte et on rembourse le client.
   Pourquoi c'est necessaire : un panel ne passe pas une commande bloquee en
   « annulee ». Elle reste « en cours » indefiniment. Or `refreshBoostOrder`
   ne rembourse que sur CANCELED ou FAILED — une commande qui ne demarre
   jamais n'etait donc JAMAIS remboursee, et l'argent du client restait chez
   nous sans contrepartie. Constate en production : une commande de 500 F a
   zero abonne livre depuis huit jours.
   Peakerr n'expose pas d'annulation : la, on assume de rembourser sans
   pouvoir recuperer. AccKit, lui, sait annuler : on tente donc l'annulation
   AVANT de rembourser, pour recuperer aussi notre mise. */
const BLOCAGE_JOURS = 5;

/** Passe une commande de boost : valide, débite le solde, envoie au panel. */
export async function placeBoostOrder(
  userId: string,
  input: {
    network: string;
    service: string;
    tier: string;
    link: string;
    quantity: number;
  },
): Promise<BoostOrder> {
  const provider = activeBoostProvider();
  const found = findTier(provider, input.network, input.service, input.tier);
  /* Un palier absent du catalogue et un palier que le fournisseur ACTIF ne
     sert pas sont deux choses differentes pour le client : la premiere est une
     erreur de sa part, la seconde une indisponibilite de notre cote. */
  if (!found) {
    const existsAtAll = findTier("peakerr", input.network, input.service, input.tier)
      ?? findTier("acckit", input.network, input.service, input.tier);
    throw new BoostError(
      existsAtAll ? "UNAVAILABLE" : "INVALID",
      existsAtAll
        ? "Ce service n'est pas disponible en ce moment."
        : "Service introuvable.",
    );
  }
  const { network: n, service: s, tier: t } = found;

  /* Service SUSPENDU a la main : la livraison ne part plus alors que le
     catalogue est techniquement valide. Le refus doit vivre ICI et pas
     seulement dans la page : cacher un bouton n'empeche personne de rejouer
     la requete, et encaisser ce qu'on ne peut pas livrer est precisement ce
     qu'on cherche a eviter. On renvoie la raison telle quelle au client. */
  if (s.paused) {
    throw new BoostError("UNAVAILABLE", s.paused);
  }

  const link = input.link.trim();
  if (!/^https?:\/\/.+/i.test(link)) {
    throw new BoostError(
      "INVALID",
      "Lien invalide (il doit commencer par https://).",
    );
  }
  /* Le lien correspond-il au service demande ? Sur 51 commandes, 10 ont ete
     remboursees — et aucune par manque de solde : Peakerr les a toutes
     acceptees puis annulees, parce que le client avait donne un lien de
     profil pour des vues, un lien de publication pour des abonnes, ou un
     lien d un autre reseau. Refuser ici coute une phrase au client ; laisser
     passer lui coute plusieurs jours d attente et nous coute sa confiance.
     Regle validee en rejouant les 51 commandes reelles : 6 remboursements
     evites, ZERO vente reussie bloquee a tort. */
  const souci = verifierLien(n.key, `${n.key}_${s.key}_${t.key}`, link);
  if (souci) throw new BoostError("INVALID", souci);

  const qty = Math.floor(Number(input.quantity));
  if (!Number.isFinite(qty) || qty < t.min || qty > t.max) {
    throw new BoostError(
      "INVALID",
      `La quantité doit être comprise entre ${t.min} et ${t.max}.`,
    );
  }
  const priceXof = boostPriceXof(t, qty);

  /* Garde-fou vente a perte. Le prix ne depend plus du cout fournisseur (il
     est fixe a la main dans le catalogue), donc une faute de frappe sur un
     tarif, ou une hausse chez le panel, se vendrait silencieusement a perte.
     C'est deja arrive de justesse : les j'aime TikTok coutent 513 F/1000 chez
     AccKit pour un prix de vente historique de 500 F. On refuse plutot que de
     payer pour livrer. */
  const costXof = (qty / 1000) * t.costPer1000Xof;
  if (priceXof < costXof) {
    console.error(
      `[boost] vente a perte refusee : ${n.key}/${s.key}/${t.key} ` +
        `chez ${provider} — prix ${priceXof} F < cout ${Math.ceil(costXof)} F ` +
        `pour ${qty} unites. Corriger pricePer1000Xof dans le catalogue.`,
    );
    throw new BoostError(
      "UNAVAILABLE",
      "Ce service est momentanément indisponible. Choisis-en un autre.",
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { balance: true },
  });
  if (!user) throw new BoostError("INVALID", "Utilisateur introuvable.");
  if (user.balance < priceXof) {
    throw new BoostError("FUNDS", "Solde insuffisant. Rechargez votre compte.");
  }

  // 1) Commande chez le panel (avant le débit : si ça échoue, rien n'est prélevé).
  let orderId: string;
  try {
    ({ orderId } = await smm.addOrder(provider, t.serviceId, link, qty));
  } catch (e) {
    if (e instanceof BoostProviderError) {
      throw new BoostError("PROVIDER", e.message);
    }
    throw e;
  }

  // 2) Débit + création (atomique).
  try {
    return await prisma.$transaction(async (db) => {
      const bo = await db.boostOrder.create({
        data: {
          userId,
          network: n.key,
          serviceKey: `${n.key}_${s.key}_${t.key}`,
          serviceLabel: `${n.label} · ${s.label} (${t.label})`,
          // Le fournisseur est enregistre AVEC la commande : c'est lui, et pas
          // le fournisseur actif du jour, qu'il faudra interroger ensuite.
          provider,
          providerServiceId: t.serviceId,
          link,
          quantity: qty,
          priceXof,
          providerOrderId: orderId,
          status: "PENDING",
        },
      });
      await applyWalletTx({
        userId,
        type: "PURCHASE",
        amount: -priceXof,
        description: `Boost ${n.label} · ${s.label}`,
        requireFunds: true,
        client: db,
      });
      return bo;
    });
  } catch (e) {
    if (e instanceof InsufficientFundsError) {
      throw new BoostError("FUNDS", "Solde insuffisant.");
    }
    throw e;
  }
}

async function refundBoost(bo: BoostOrder): Promise<void> {
  let rembourse = false;
  await prisma.$transaction(async (db) => {
    /* Revendication atomique AVANT de crediter. Le « lire puis decider »
       qui etait ici laissait deux appels simultanes crediter chacun le
       solde : meme bug que sur les activations, ou une seule activation a
       ete remboursee 21 fois. updateMany avec refunded:false dans le WHERE
       garantit qu'un seul appel voit count === 1. */
    const claim = await db.boostOrder.updateMany({
      where: { id: bo.id, refunded: false },
      data: { refunded: true, status: "REFUNDED" },
    });
    if (claim.count === 0) return; // deja rembourse par un appel concurrent
    await applyWalletTx({
      userId: bo.userId,
      type: "REFUND",
      amount: bo.priceXof,
      description: `Remboursement · ${bo.serviceLabel}`,
      client: db,
    });
    rembourse = true;
  });

  /* On prévient le client. Sans ça il commande, Peakerr annule, on rembourse
     — et il n'en sait rien tant qu'il ne rouvre pas la page. Il croit avoir
     payé pour rien. Hors transaction et best-effort : un envoi raté ne doit
     pas annuler un remboursement déjà inscrit en base. */
  if (rembourse) {
    pushToUser(bo.userId, {
      title: "Commande boost remboursée",
      body: `${bo.serviceLabel} n'a pas pu être livrée. Tes ${bo.priceXof.toLocaleString("fr-FR")} F CFA sont de retour sur ton solde.`,
      url: "/boost",
      tag: `boost-remb-${bo.id}`,
    }).catch(() => {
      /* notification best-effort */
    });
  }
}

/** Interroge le panel pour mettre à jour l'état d'une commande (+ remboursement). */
export async function refreshBoostOrder(
  userId: string,
  id: string,
): Promise<BoostOrder | null> {
  const bo = await prisma.boostOrder.findFirst({ where: { id, userId } });
  if (!bo) return null;
  if (TERMINAL.includes(bo.status) || !bo.providerOrderId) return bo;

  let st;
  try {
    // On interroge le panel QUI A RECU la commande, pas le fournisseur actif.
    st = await smm.status(providerOf(bo.provider), bo.providerOrderId);
  } catch {
    return bo; // erreur transitoire : on réessaiera
  }
  const status = normalizeStatus(st.status);
  const updated = await prisma.boostOrder.update({
    where: { id: bo.id },
    data: { status, startCount: st.startCount, remains: st.remains },
  });

  // Annulé / échoué -> remboursement (idempotent).
  if ((status === "CANCELED" || status === "FAILED") && !bo.refunded) {
    await refundBoost(updated);
    return prisma.boostOrder.findUnique({ where: { id: bo.id } });
  }
  return updated;
}

/** Rafraîchit les commandes non terminées d'un utilisateur (au chargement). */
export async function refreshUserBoosts(userId: string): Promise<void> {
  const pending = await prisma.boostOrder.findMany({
    where: { userId, status: { notIn: TERMINAL } },
    select: { id: true },
    take: 20,
  });
  for (const p of pending) await refreshBoostOrder(userId, p.id);
}

/** (Admin) Demande un refill au panel pour une commande (services refill=true). */
export async function refillBoostOrder(
  id: string,
): Promise<{ ok: boolean; message: string }> {
  const bo = await prisma.boostOrder.findUnique({ where: { id } });
  if (!bo || !bo.providerOrderId) {
    return { ok: false, message: "Commande introuvable." };
  }
  const provider = providerOf(bo.provider);

  // Le statut affiché (« En attente ») peut être périmé : on relit le vrai état
  // chez le panel AVANT de refiller (souvent la commande est bien livrée).
  try {
    const st = await smm.status(provider, bo.providerOrderId);
    await prisma.boostOrder.update({
      where: { id: bo.id },
      data: {
        status: normalizeStatus(st.status),
        startCount: st.startCount,
        remains: st.remains,
      },
    });
  } catch {
    /* statut non lu : on tente quand même le refill */
  }

  /* AccKit n'a pas d'action `refill` : plutôt qu'un échec sec, on dit où
     cliquer. La recharge existe bien chez eux, mais seulement à la main. */
  if (!boostProviderInfo(provider).canRefill) {
    return {
      ok: false,
      message:
        `${boostProviderInfo(provider).label} ne permet pas le refill par API. ` +
        `Recharge à la main sur acckit.com/buff-like/history ` +
        `(commande n° ${bo.providerOrderId}).`,
    };
  }

  try {
    const { refillId } = await smm.refill(provider, bo.providerOrderId);
    return {
      ok: true,
      message: `Refill demandé (réf. ${refillId}). Les abonnés perdus seront rechargés sous peu.`,
    };
  } catch (e) {
    if (e instanceof BoostProviderError) return { ok: false, message: e.message };
    return { ok: false, message: "Erreur lors du refill." };
  }
}

export function listBoostOrders(userId: string, take = 30) {
  return prisma.boostOrder.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take,
  });
}

/**
 * Rafraîchit les commandes non terminées de TOUS les clients.
 *
 * Pourquoi cette fonction existe : jusqu'ici le statut d'une commande Boost
 * n'était mis à jour QUE lorsque le client rouvrait sa page /boost. Un client
 * qui commande et ne revient pas laissait sa commande figée sur « En cours »
 * indéfiniment — constaté en production : une commande bloquée depuis 20
 * jours. Et surtout, si Peakerr l'avait annulée, **le remboursement ne
 * partait jamais** : `refreshBoostOrder` est le seul endroit qui rembourse.
 *
 * Appelée par le cron quotidien. `deadlineMs` : la fonction Vercel est coupée
 * à 60 s et cette tâche partage son passage avec d'autres — on s'arrête avant,
 * le reste part au prochain tour.
 */
export async function sweepPendingBoosts(
  opts: { limit?: number; deadlineMs?: number } = {},
): Promise<{ checked: number; refunded: number; bloquees: number }> {
  const pending = await prisma.boostOrder.findMany({
    where: { status: { notIn: TERMINAL }, providerOrderId: { not: null } },
    select: { id: true, userId: true },
    orderBy: { createdAt: "asc" }, // les plus vieilles d'abord
    take: opts.limit ?? 60,
  });

  const debut = Date.now();
  const deadline = opts.deadlineMs ?? 20_000;
  let checked = 0;
  let refunded = 0;
  let bloquees = 0;

  for (const p of pending) {
    if (Date.now() - debut > deadline) break;
    try {
      const avant = await prisma.boostOrder.findUnique({
        where: { id: p.id },
        select: { refunded: true },
      });
      const apres = await refreshBoostOrder(p.userId, p.id);
      checked++;
      if (apres?.refunded && !avant?.refunded) {
        refunded++;
        continue;
      }

      /* Commande enlisee : rien livre depuis trop longtemps. `remains` est le
         nombre d'unites restant a livrer ; s'il vaut encore la quantite
         commandee, le panel n'a strictement rien fait. `refundBoost` porte sa
         propre revendication atomique, donc un double passage ne peut pas
         crediter deux fois. */
      if (apres && !apres.refunded && !TERMINAL.includes(apres.status)) {
        const jours = (Date.now() - apres.createdAt.getTime()) / 86_400_000;
        const rienLivre = (apres.remains ?? apres.quantity) >= apres.quantity;
        if (jours >= BLOCAGE_JOURS && rienLivre) {
          /* Avant de rembourser de notre poche, on demande au panel d'annuler.
             AccKit sait le faire (Peakerr non) : quand ca marche, le panel
             nous rend notre mise et le remboursement client ne coute plus
             rien. Best-effort — un echec ne doit pas empecher le client
             d'etre rembourse, c'est lui la priorite. */
          const prov = providerOf(apres.provider);
          if (boostProviderInfo(prov).canCancel && apres.providerOrderId) {
            await smm.cancel(prov, apres.providerOrderId).catch((e) => {
              console.warn(
                `[boost] annulation refusee pour ${apres.id} :`,
                (e as Error).message,
              );
            });
          }
          await refundBoost(apres);
          bloquees++;
          console.warn(
            `[boost] commande enlisee remboursee : ${apres.id} ` +
              `(${jours.toFixed(1)} j, 0 livre sur ${apres.quantity})`,
          );
        }
      }
    } catch (e) {
      // Une commande qui échoue ne doit pas arrêter le balayage.
      console.error(
        "[boost] synchronisation échouée",
        p.id,
        (e as Error).message,
      );
    }
  }
  return { checked, refunded, bloquees };
}
