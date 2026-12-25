import "server-only";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { getSettings, type AppSettings } from "@/lib/settings";
import { computePublicPriceXof } from "@/lib/pricing";
import { applyWalletTx, InsufficientFundsError } from "@/lib/wallet";
import { heroRest, HeroRestError } from "@/lib/herosms/rest";
import type { EmailActivation } from "@/generated/prisma/client";

/**
 * Adresses e-mail JETABLES (HeroSMS, API REST `/api/v1/emails`).
 *
 * Le client choisit un SITE (celui où il va s'inscrire), on lui propose des
 * DOMAINES avec leur prix, il en prend un → on génère une adresse jetable qui
 * reçoit le mail de vérification. Pas de webhook côté HeroSMS pour l'e-mail :
 * la page d'attente INTERROGE `GET /emails/{id}` jusqu'à réception.
 *
 * Même logique argent que la Location : on achète d'abord, on débite ensuite
 * (après pré-vérification du solde), remboursement idempotent via verrou de
 * statut.
 */

/** L'e-mail jetable n'est proposé que quand HeroSMS est le fournisseur actif. */
export const EMAILS_ENABLED =
  env.smsProvider === "herosms" && Boolean(env.heroSms.apiKey);

/** Sites populaires proposés en raccourci (le client peut en saisir un autre). */
export const POPULAR_SITES: { label: string; site: string }[] = [
  { label: "Instagram", site: "instagram.com" },
  { label: "Facebook", site: "facebook.com" },
  { label: "Twitter / X", site: "x.com" },
  { label: "TikTok", site: "tiktok.com" },
  { label: "Discord", site: "discord.com" },
  { label: "Telegram", site: "telegram.org" },
  { label: "Reddit", site: "reddit.com" },
  { label: "LinkedIn", site: "linkedin.com" },
];

export class EmailError extends Error {
  code: "UNAVAILABLE" | "PROVIDER" | "FUNDS" | "BAD_INPUT";
  constructor(code: EmailError["code"], message: string) {
    super(message);
    this.name = "EmailError";
    this.code = code;
  }
}

/**
 * Normalise une saisie de site en nom d'hôte : retire le protocole, le chemin,
 * le `www.`, les espaces et la casse. "https://WWW.Telegram.org/x" → "telegram.org".
 */
export function normalizeSite(input: string): string {
  let s = (input || "").trim().toLowerCase();
  if (!s) return "";
  s = s.replace(/^[a-z]+:\/\//, ""); // protocole
  s = s.split("/")[0]; // chemin
  s = s.split("?")[0].split("#")[0];
  s = s.replace(/^www\./, "");
  // Garde uniquement les caractères valides d'un nom d'hôte.
  s = s.replace(/[^a-z0-9.-]/g, "");
  return s;
}

/** Un site ressemble-t-il à un domaine valide (au moins un point, un TLD) ? */
export function isValidSite(site: string): boolean {
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(site) && site.length <= 80;
}

/** Prix public d'une adresse e-mail = coût réel × fx + marge FIXE e-mail. */
function emailPriceXof(cost: number, settings: AppSettings): number {
  const P = env.pricing.emailProfitXof;
  return computePublicPriceXof(cost, {
    ...settings,
    tier1ProfitXof: P,
    tier2ProfitXof: P,
    tier3ProfitXof: P,
  });
}

export interface EmailDomainOffer {
  domain: string;
  count: number;
  rawCost: number;
  priceXof: number;
}

/**
 * Domaines disponibles pour un site, prix public calculé, triés du moins cher
 * au plus cher. Plafonné : des centaines de domaines quasi identiques n'aident
 * pas le client à choisir.
 */
export async function getEmailDomains(
  site: string,
  limit = 24,
): Promise<EmailDomainOffer[]> {
  if (!EMAILS_ENABLED) throw new EmailError("UNAVAILABLE", "Indisponible.");
  if (!isValidSite(site)) throw new EmailError("BAD_INPUT", "Site invalide.");

  let domains: Awaited<ReturnType<typeof heroRest.emailDomains>>;
  try {
    domains = await heroRest.emailDomains(site);
  } catch (e) {
    if (e instanceof HeroRestError) {
      throw new EmailError("PROVIDER", "Fournisseur momentanément indisponible.");
    }
    throw e;
  }

  const settings = await getSettings();
  const offers: EmailDomainOffer[] = domains.map((d) => ({
    domain: d.name,
    count: d.count,
    rawCost: d.cost,
    priceXof: emailPriceXof(d.cost, settings),
  }));
  // Déjà triés par coût croissant côté client REST ; on borne l'affichage.
  return offers.slice(0, limit);
}

/**
 * Achète une adresse e-mail jetable. Débit APRÈS obtention (comme la Location) :
 * pré-vérifie le solde pour ne pas laisser d'adresse orpheline.
 */
export async function createEmailActivation(
  userId: string,
  siteInput: string,
  domain: string,
): Promise<EmailActivation> {
  if (!EMAILS_ENABLED)
    throw new EmailError("BAD_INPUT", "Service e-mail indisponible.");
  const site = normalizeSite(siteInput);
  if (!isValidSite(site)) throw new EmailError("BAD_INPUT", "Site invalide.");
  if (!domain || domain.length > 120)
    throw new EmailError("BAD_INPUT", "Domaine invalide.");

  const settings = await getSettings();

  // 1) Reconfirmer le domaine + son prix côté fournisseur (anti-dérive).
  let rawCost: number;
  try {
    const domains = await heroRest.emailDomains(site);
    const found = domains.find((d) => d.name === domain);
    if (!found) {
      throw new EmailError(
        "UNAVAILABLE",
        "Ce domaine n'est plus disponible pour ce site.",
      );
    }
    rawCost = found.cost;
  } catch (e) {
    if (e instanceof EmailError) throw e;
    throw new EmailError("PROVIDER", "Fournisseur momentanément indisponible.");
  }

  // Prix affiché = prix débité : on calcule sur le coût reconfirmé.
  const priceXof = emailPriceXof(rawCost, settings);

  // 2) Pré-vérifier le solde AVANT d'acheter (évite une adresse orpheline).
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { balance: true },
  });
  if (!user || user.balance < priceXof) {
    throw new EmailError("FUNDS", "Solde insuffisant.");
  }

  // 3) Acheter (le débit vient après). maxPrice tolère une petite dérive.
  let bought: Awaited<ReturnType<typeof heroRest.buyEmail>>;
  try {
    bought = await heroRest.buyEmail({
      site,
      domain,
      maxPrice: Math.max(rawCost, rawCost * (1 + settings.maxPriceBuffer)),
    });
  } catch (e) {
    if (e instanceof HeroRestError) {
      if (e.code === "NO_BALANCE")
        throw new EmailError("PROVIDER", "Service momentanément indisponible.");
      if (e.code === "OFFER_NOT_FOUND" || e.code === "OUT_OF_STOCK")
        throw new EmailError("UNAVAILABLE", "Plus d'adresse disponible.");
      if (e.status === 422) throw new EmailError("BAD_INPUT", e.message);
      throw new EmailError("PROVIDER", "Fournisseur momentanément indisponible.");
    }
    throw e;
  }

  const address = String(bought.email ?? "").trim();

  // 4) Débit + création (atomiques).
  try {
    return await prisma.$transaction(async (db) => {
      const created = await db.emailActivation.create({
        data: {
          userId,
          providerEmailId: String(bought.id),
          site,
          domain,
          address,
          priceXof,
          costRaw: typeof bought.cost === "number" ? bought.cost : rawCost,
          status: "WAITING",
        },
      });
      await applyWalletTx({
        userId,
        type: "PURCHASE",
        amount: -priceXof,
        description: `Adresse e-mail · ${site}`,
        requireFunds: true,
        client: db,
      });
      return created;
    });
  } catch (e) {
    if (e instanceof InsufficientFundsError)
      throw new EmailError("FUNDS", "Solde insuffisant.");
    throw e;
  }
}

/** Statut HeroSMS (WAIT/SUCCESS/CANCEL) normalisé en majuscules. */
function providerStatus(s: string | undefined): "WAIT" | "SUCCESS" | "CANCEL" | "" {
  const u = (s ?? "").toUpperCase();
  if (u === "WAIT" || u === "SUCCESS" || u === "CANCEL") return u;
  return "";
}

/**
 * Rembourse le client et clôt l'activation (statut CANCELLED). Idempotent : le
 * statut sert de verrou atomique, on ne rembourse jamais deux fois.
 */
async function finishEmailRefund(row: EmailActivation, label: string): Promise<void> {
  await prisma.$transaction(async (db) => {
    const claim = await db.emailActivation.updateMany({
      where: { id: row.id, status: "WAITING" },
      data: { status: "CANCELLED", refunded: true },
    });
    if (claim.count === 0) return; // déjà traité : pas de double remboursement
    await applyWalletTx({
      userId: row.userId,
      type: "REFUND",
      amount: row.priceXof,
      description: `${label} · ${row.site}`,
      client: db,
    });
  });
}

/**
 * Interroge HeroSMS et met à jour la ligne : enregistre le code+message reçu,
 * ou rembourse si HeroSMS a annulé/expiré sans message. Renvoie la ligne à jour.
 */
export async function refreshEmailActivation(
  row: EmailActivation,
): Promise<EmailActivation> {
  if (row.status !== "WAITING") return row;

  let remote: Awaited<ReturnType<typeof heroRest.getEmail>>;
  try {
    remote = await heroRest.getEmail(row.providerEmailId);
  } catch {
    return row; // réseau : on réessaiera au prochain polling
  }

  const st = providerStatus(remote.status);

  if (st === "SUCCESS") {
    // Revendication atomique : plusieurs pollings arrivent en parallèle.
    const code = remote.value ? String(remote.value) : null;
    const message = remote.message ? String(remote.message) : null;
    const address = String(remote.email ?? row.address ?? "").trim();
    await prisma.emailActivation.updateMany({
      where: { id: row.id, status: "WAITING" },
      data: { status: "RECEIVED", code, message, address },
    });
    return (await prisma.emailActivation.findUnique({ where: { id: row.id } })) ?? row;
  }

  if (st === "CANCEL") {
    // HeroSMS a annulé/expiré sans message : on rembourse le client.
    await finishEmailRefund(row, "Remboursement e-mail (expiré)");
    return (await prisma.emailActivation.findUnique({ where: { id: row.id } })) ?? row;
  }

  // Toujours en attente : rien à changer (on garde l'adresse déjà stockée).
  return row;
}

export function listEmailActivations(userId: string): Promise<EmailActivation[]> {
  return prisma.emailActivation.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}

export async function getEmailActivationForUser(
  userId: string,
  id: string,
): Promise<EmailActivation | null> {
  const r = await prisma.emailActivation.findUnique({ where: { id } });
  return r && r.userId === userId ? r : null;
}

/**
 * Annulation par l'UTILISATEUR : rembourse tant qu'aucun message n'est arrivé.
 * On relit d'abord en direct pour ne pas rembourser une adresse qui vient de
 * recevoir son code.
 */
export async function cancelEmailActivation(
  userId: string,
  id: string,
): Promise<{ ok: boolean; message?: string }> {
  const row = await prisma.emailActivation.findUnique({ where: { id } });
  if (!row || row.userId !== userId) {
    return { ok: false, message: "Adresse introuvable." };
  }
  if (row.status !== "WAITING") {
    return { ok: false, message: "Cette adresse ne peut plus être annulée." };
  }

  // Relire en direct : évite d'annuler juste après l'arrivée d'un message.
  const fresh = await refreshEmailActivation(row);
  if (fresh.status === "RECEIVED") {
    return {
      ok: false,
      message:
        "Un message a déjà été reçu sur cette adresse — le remboursement n'est pas possible.",
    };
  }
  if (fresh.status !== "WAITING") {
    return { ok: true }; // déjà remboursée (expirée) entre-temps
  }

  try {
    await heroRest.cancelEmail(row.providerEmailId);
  } catch (e) {
    if (e instanceof HeroRestError) {
      if (e.code === "EARLY_CANCEL_DENIED") {
        return {
          ok: false,
          message:
            "Patientez quelques instants avant d'annuler (le message peut encore arriver).",
        };
      }
      if (e.code === "CANCEL_DENIED_MESSAGE_RECEIVED") {
        await refreshEmailActivation(row);
        return {
          ok: false,
          message: "Un message a déjà été reçu — le remboursement n'est pas possible.",
        };
      }
      // ACTIVATION_CANCELED : déjà annulée côté HeroSMS → on rembourse quand même.
      if (e.code !== "ACTIVATION_CANCELED") {
        return { ok: false, message: "Annulation refusée. Réessayez dans un instant." };
      }
    } else {
      throw e;
    }
  }

  await finishEmailRefund(row, "Remboursement e-mail");
  return { ok: true };
}

/** (Admin) Force le remboursement d'une activation e-mail en attente. */
export async function adminRefundEmail(
  id: string,
): Promise<{ ok: boolean; message?: string }> {
  const row = await prisma.emailActivation.findUnique({ where: { id } });
  if (!row) return { ok: false, message: "Adresse introuvable." };
  if (row.status !== "WAITING") {
    return { ok: false, message: "Adresse déjà terminée ou remboursée." };
  }
  // Best-effort côté fournisseur, remboursement client dans tous les cas.
  await heroRest.cancelEmail(row.providerEmailId).catch(() => {});
  await finishEmailRefund(row, "Remboursement e-mail (admin)");
  return { ok: true };
}
