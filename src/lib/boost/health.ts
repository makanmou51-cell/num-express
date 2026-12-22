import "server-only";
import { peakerr } from "@/lib/peakerr/client";
import { BOOST_CATALOG } from "@/lib/boost/catalog";
import { env } from "@/lib/env";
import { sendMail } from "@/lib/mailer";

/**
 * Chien de garde du catalogue Boost.
 *
 * Peakerr SUPPRIME régulièrement des services. Quand l'un des `peakerrServiceId`
 * du catalogue disparaît, les commandes de ce service échouent en silence avec
 * « ID invalid » — et on ne le découvre qu'en voyant les ventes chuter. Ce
 * module interroge Peakerr et vérifie que chaque ID du catalogue existe encore,
 * pour pouvoir ALERTER avant que ça coûte des ventes.
 */

export interface DeadBoostService {
  network: string;
  service: string;
  tier: string;
  id: number;
}

export interface BoostHealth {
  /** Nombre d'IDs contrôlés. */
  checked: number;
  /** Services dont l'ID n'existe plus chez Peakerr. */
  dead: DeadBoostService[];
  /** Vrai seulement si le contrôle a abouti ET aucun service n'est mort. */
  ok: boolean;
  /** Le contrôle a pu interroger Peakerr (sinon on ne conclut rien). */
  conclusive: boolean;
  error?: string;
}

/** Vérifie que tous les `peakerrServiceId` du catalogue existent encore chez Peakerr. */
export async function auditBoostCatalog(): Promise<BoostHealth> {
  let liveIds: Set<number>;
  try {
    const services = await peakerr.services();
    liveIds = new Set(services.map((s) => Number(s.service)));
    // Une liste vide = réponse anormale (clé invalide, panne) : on ne conclut
    // PAS « tout est mort », sinon on enverrait une fausse alerte catastrophe.
    if (liveIds.size === 0) {
      return { checked: 0, dead: [], ok: false, conclusive: false, error: "Liste Peakerr vide." };
    }
  } catch (e) {
    return { checked: 0, dead: [], ok: false, conclusive: false, error: (e as Error).message };
  }

  const dead: DeadBoostService[] = [];
  let checked = 0;
  for (const n of BOOST_CATALOG) {
    for (const s of n.services) {
      for (const t of s.tiers) {
        if (t.peakerrServiceId <= 0) continue; // service volontairement désactivé
        checked++;
        if (!liveIds.has(t.peakerrServiceId)) {
          dead.push({ network: n.label, service: s.label, tier: t.label, id: t.peakerrServiceId });
        }
      }
    }
  }
  return { checked, dead, ok: dead.length === 0, conclusive: true };
}

/** Prévient l'admin par e-mail qu'au moins un service Boost est mort chez Peakerr. */
export async function sendBoostHealthAlert(dead: DeadBoostService[]): Promise<void> {
  if (!dead.length || !env.adminEmails.length) return;

  const lignes = dead.map((d) => `• ${d.network} · ${d.service} (${d.tier}) — ID ${d.id}`);
  const text =
    `Alerte Boost — num express\n\n` +
    `${dead.length} service(s) Boost ne sont plus reconnus par Peakerr (supprimés). ` +
    `Les commandes de ces services échouent avec « ID invalid » :\n\n` +
    lignes.join("\n") +
    `\n\nÀ corriger : remplacer ces IDs dans src/lib/boost/catalog.ts par des services Peakerr valides ` +
    `(voir la page Admin → Diagnostic, panneau « Services Boost »).`;

  const html =
    `<div style="font-family:system-ui,-apple-system,sans-serif;color:#0f172a;max-width:520px;margin:auto">` +
    `<h2 style="font-size:17px;margin:0 0 8px">⚠️ ${dead.length} service(s) Boost à réparer</h2>` +
    `<p style="color:#475569;line-height:1.5;margin:0 0 12px">Peakerr a supprimé ces services : les commandes échouent avec «&nbsp;ID invalid&nbsp;». À remplacer dans le catalogue Boost.</p>` +
    `<ul style="color:#0f172a;line-height:1.7;padding-left:18px;margin:0">${dead
      .map((d) => `<li><strong>${d.network}</strong> · ${d.service} <em style="color:#64748b">(${d.tier})</em> — ID ${d.id}</li>`)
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
