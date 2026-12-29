import { Card, Badge } from "@/components/ui";
import { auditBoostCatalog } from "@/lib/boost/health";

/**
 * Santé du catalogue Boost : vérifie en direct, chez le fournisseur ACTIF, que
 * chaque service vendu est encore commandable ET rentable. Un service supprimé
 * fait échouer ses commandes avec « ID invalid » ; un service dont le tarif est
 * monté au-dessus de notre prix nous ferait vendre à perte. Ce panneau le
 * montre d'un coup d'œil (et le cron en envoie l'alerte par e-mail 1×/jour).
 */
export async function BoostHealthProbe() {
  const h = await auditBoostCatalog();

  const badge = !h.conclusive
    ? { cls: "bg-gray-100 text-gray-700", txt: "Non vérifié" }
    : h.ok
      ? { cls: "bg-green-100 text-green-800", txt: `${h.checked}/${h.checked} OK` }
      : { cls: "bg-red-100 text-red-700", txt: `${h.dead.length} à réparer` };

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-bold">Services Boost ({h.providerLabel})</h2>
        <Badge className={badge.cls}>{badge.txt}</Badge>
      </div>
      <p className="mt-1 text-sm text-muted">
        Vérifie que chaque service du catalogue Boost existe toujours chez{" "}
        {h.providerLabel}, reste commandable par API, et coûte toujours moins
        cher que notre prix de vente.
      </p>

      {!h.conclusive ? (
        <p className="mt-3 text-sm text-red-600">
          {h.providerLabel} injoignable : {h.error}
        </p>
      ) : h.ok ? (
        <p className="mt-3 text-sm font-medium text-green-700">
          ✅ Les {h.checked} services sont tous valides.
        </p>
      ) : (
        <div className="mt-3">
          <p className="text-sm font-medium text-red-700">
            {h.dead.length} service(s) à corriger dans le catalogue :
          </p>
          <ul className="mt-1.5 space-y-1 text-sm text-red-700">
            {h.dead.map((d) => (
              <li key={`${d.id}-${d.tier}`}>
                ⚠️ <strong>{d.network}</strong> · {d.service}{" "}
                <span className="text-muted">
                  ({d.tier}) — ID {d.id}
                </span>
                <br />
                <span className="text-xs text-amber-700">{d.raison}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
