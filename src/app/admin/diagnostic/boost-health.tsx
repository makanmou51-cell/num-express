import { Card, Badge } from "@/components/ui";
import { auditBoostCatalog } from "@/lib/boost/health";

/**
 * Santé du catalogue Boost : vérifie en direct, chez Peakerr, que chaque
 * service vendu existe toujours. Un service supprimé par Peakerr = commandes
 * « ID invalid ». Ce panneau le montre d'un coup d'œil (et le cron en envoie
 * l'alerte par e-mail une fois par jour).
 */
export async function BoostHealthProbe() {
  const h = await auditBoostCatalog();

  const badge = !h.conclusive
    ? { cls: "bg-gray-100 text-gray-700", txt: "Non vérifié" }
    : h.ok
      ? { cls: "bg-green-100 text-green-800", txt: `${h.checked}/${h.checked} OK` }
      : { cls: "bg-red-100 text-red-700", txt: `${h.dead.length} mort(s)` };

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-bold">Services Boost (Peakerr)</h2>
        <Badge className={badge.cls}>{badge.txt}</Badge>
      </div>
      <p className="mt-1 text-sm text-muted">
        Vérifie que chaque service du catalogue Boost existe toujours chez
        Peakerr. Un service supprimé par Peakerr fait échouer ses commandes avec
        «&nbsp;ID invalid&nbsp;».
      </p>

      {!h.conclusive ? (
        <p className="mt-3 text-sm text-red-600">
          Peakerr injoignable : {h.error}
        </p>
      ) : h.ok ? (
        <p className="mt-3 text-sm font-medium text-green-700">
          ✅ Les {h.checked} services sont tous valides.
        </p>
      ) : (
        <div className="mt-3">
          <p className="text-sm font-medium text-red-700">
            {h.dead.length} service(s) à remplacer dans le catalogue :
          </p>
          <ul className="mt-1.5 space-y-1 text-sm text-red-700">
            {h.dead.map((d) => (
              <li key={d.id}>
                ⚠️ <strong>{d.network}</strong> · {d.service}{" "}
                <span className="text-muted">
                  ({d.tier}) — ID {d.id}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
