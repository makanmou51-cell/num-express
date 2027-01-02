import "server-only";
import {
  smm,
  activeBoostProvider,
  boostProviderInfo,
} from "@/lib/boost/provider";
import { BOOST_CATALOG, offerFor } from "@/lib/boost/catalog";
import { env } from "@/lib/env";
import { sendMail } from "@/lib/mailer";

/**
 * Chien de garde du catalogue Boost.
 *
 * Les panels SMM SUPPRIMENT régulièrement des services. Quand l'un des IDs du
 * catalogue disparaît, les commandes de ce service échouent en silence avec
 * « ID invalid » — et on ne le découvre qu'en voyant les ventes chuter. Ce
 * module interroge le fournisseur ACTIF et vérifie que chaque ID du catalogue
 * existe encore, pour pouvoir ALERTER avant que ça coûte des ventes.
 *
 * Le contrôle va plus loin que l'existence, parce que chez AccKit un ID peut
 * exister tout en étant devenu incommandable ou non rentable :
 *   • le type doit rester « Default » (seul type commandable par API) ;
 *   • le tarif doit rester sous notre prix de vente, sinon chaque commande
 *     nous coûterait plus qu'elle ne rapporte ;
 *   • le tarif ne doit pas non plus s'ÉCARTER de celui qu'on a enregistré,
 *     même à la baisse — un coût qui s'effondre laisse un prix de vente
 *     devenu absurde, et le produit cesse simplement de se vendre.
 *
 * Ce que ce contrôle ne saura JAMAIS faire : dire si un service LIVRE. Un ID
 * peut exister, être du bon type, être au bon prix, et ne rien livrer du tout
 * — c'est arrivé aux commentaires Instagram. Seule une vraie commande tranche.
 */

/**
 * Écart toléré entre le coût réel et le coût inscrit au catalogue.
 *
 * Pourquoi pas un seuil sur la MARGE : une marge énorme est normale dans ce
 * métier — Peakerr vend des vues Instagram 100 F le millier pour 2 F de coût,
 * soit cinquante fois. Alerter là-dessus ne ferait que du bruit. Ce qui est
 * anormal, c'est que le coût bouge sous un prix calculé sur l'ancien.
 */
const DERIVE_COUT_MAX = 0.25;

export interface DeadBoostService {
  network: string;
  service: string;
  tier: string;
  id: number;
  /** Ce qui ne va pas : disparu, type incommandable, ou trop cher. */
  raison: string;
}

export interface BoostHealth {
  /** Fournisseur contrôlé. */
  provider: string;
  providerLabel: string;
  /** Nombre d'IDs contrôlés. */
  checked: number;
  /** Services inutilisables chez le fournisseur actif. */
  dead: DeadBoostService[];
  /** Vrai seulement si le contrôle a abouti ET aucun service n'est cassé. */
  ok: boolean;
  /** Le contrôle a pu interroger le panel (sinon on ne conclut rien). */
  conclusive: boolean;
  error?: string;
}

/** Vérifie que chaque service du catalogue est encore commandable et rentable. */
export async function auditBoostCatalog(): Promise<BoostHealth> {
  const provider = activeBoostProvider();
  const cfg = boostProviderInfo(provider);
  const base = { provider, providerLabel: cfg.label };

  let live: Map<number, { type: string; rate: number }>;
  try {
    const services = await smm.services(provider);
    live = new Map(
      services.map((s) => [
        Number(s.service),
        { type: String(s.type ?? ""), rate: Number(s.rate) || 0 },
      ]),
    );
    // Une liste vide = réponse anormale (clé invalide, panne) : on ne conclut
    // PAS « tout est mort », sinon on enverrait une fausse alerte catastrophe.
    if (live.size === 0) {
      return {
        ...base,
        checked: 0,
        dead: [],
        ok: false,
        conclusive: false,
        error: `Liste ${cfg.label} vide.`,
      };
    }
  } catch (e) {
    return {
      ...base,
      checked: 0,
      dead: [],
      ok: false,
      conclusive: false,
      error: (e as Error).message,
    };
  }

  const dead: DeadBoostService[] = [];
  let checked = 0;
  for (const n of BOOST_CATALOG) {
    for (const s of n.services) {
      for (const t of s.tiers) {
        const offer = offerFor(t, provider);
        if (!offer) continue; // service volontairement non servi par ce panel
        checked++;
        const found = live.get(offer.serviceId);
        const commun = {
          network: n.label,
          service: s.label,
          tier: t.label,
          id: offer.serviceId,
        };
        if (!found) {
          dead.push({ ...commun, raison: "supprimé du catalogue fournisseur" });
          continue;
        }
        if (found.type !== "Default") {
          dead.push({
            ...commun,
            raison: `type « ${found.type} » non commandable par API`,
          });
          continue;
        }
        const coutXof = cfg.rateToXof(found.rate);
        const venteXof = offer.pricePer1000Xof ?? t.pricePer1000Xof;
        if (coutXof > venteXof) {
          dead.push({
            ...commun,
            raison:
              `tarif monté à ${Math.round(coutXof).toLocaleString("fr-FR")} F/1000, ` +
              `au-dessus du prix de vente (${venteXof.toLocaleString("fr-FR")} F)`,
          });
          continue;
        }
        /* Deuxième contrôle : le coût réel a-t-il DÉRIVÉ par rapport à celui
           que le catalogue a enregistré ?

           Le test ci-dessus ne se déclenche qu'en cas de vente à perte. Il est
           donc aveugle au cas inverse, qui nous a coûté quatre jours de ventes
           nulles : les abonnés de canal WhatsApp sont restés affichés à
           9 900 F/1000 — quatre fois le tarif habituel — parce que le
           catalogue croyait qu'ils coûtaient 7 768 F alors que le fournisseur
           en demandait 404. Jamais à perte, jamais signalé, invendable.

           On ne peut PAS alerter sur la marge elle-même : une marge énorme est
           normale ici (Peakerr vend des vues Instagram 100 F pour 2 F de coût,
           soit cinquante fois). Ce qui est anormal, c'est que le coût réel
           s'écarte de celui sur lequel le prix a été calculé — dans un sens
           comme dans l'autre. */
        const coutNote = offer.costPer1000Xof;
        if (coutNote > 0) {
          const derive = (coutXof - coutNote) / coutNote;
          if (Math.abs(derive) >= DERIVE_COUT_MAX) {
            const sens = derive > 0 ? "monté" : "tombé";
            dead.push({
              ...commun,
              raison:
                `coût ${sens} à ${Math.round(coutXof).toLocaleString("fr-FR")} F/1000 ` +
                `alors que le catalogue retient ${coutNote.toLocaleString("fr-FR")} F ` +
                `(${derive > 0 ? "+" : ""}${Math.round(derive * 100)} %) — ` +
                `prix de vente à recalculer`,
            });
          }
        }
      }
    }
  }
  return { ...base, checked, dead, ok: dead.length === 0, conclusive: true };
}

/** Prévient l'admin par e-mail qu'au moins un service Boost est inutilisable. */
export async function sendBoostHealthAlert(
  dead: DeadBoostService[],
  providerLabel = boostProviderInfo().label,
): Promise<void> {
  if (!dead.length || !env.adminEmails.length) return;

  const lignes = dead.map(
    (d) => `• ${d.network} · ${d.service} (${d.tier}) — ID ${d.id} : ${d.raison}`,
  );
  const text =
    `Alerte Boost — num express\n\n` +
    `${dead.length} service(s) Boost ne sont plus utilisables chez ${providerLabel}. ` +
    `Les commandes de ces services échouent ou se vendraient à perte :\n\n` +
    lignes.join("\n") +
    `\n\nÀ corriger : remplacer ces IDs dans src/lib/boost/catalog.ts par des services ` +
    `${providerLabel} valides (voir la page Admin → Diagnostic, panneau « Services Boost »).`;

  const html =
    `<div style="font-family:system-ui,-apple-system,sans-serif;color:#0f172a;max-width:520px;margin:auto">` +
    `<h2 style="font-size:17px;margin:0 0 8px">⚠️ ${dead.length} service(s) Boost à réparer</h2>` +
    `<p style="color:#475569;line-height:1.5;margin:0 0 12px">Ces services ne sont plus utilisables chez&nbsp;${providerLabel}&nbsp;: les commandes échouent, ou se vendraient à perte. À remplacer dans le catalogue Boost.</p>` +
    `<ul style="color:#0f172a;line-height:1.7;padding-left:18px;margin:0">${dead
      .map(
        (d) =>
          `<li><strong>${d.network}</strong> · ${d.service} <em style="color:#64748b">(${d.tier})</em> — ID ${d.id}<br><span style="color:#b45309">${d.raison}</span></li>`,
      )
      .join("")}</ul>` +
    `</div>`;

  for (const to of env.adminEmails) {
    try {
      await sendMail({
        to,
        subject: `⚠️ ${dead.length} service(s) Boost à réparer — num express`,
        html,
        text,
      });
    } catch (e) {
      console.error("[boost-health] alerte e-mail échouée :", to, (e as Error).message);
    }
  }
}
