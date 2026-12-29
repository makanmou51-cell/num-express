import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { Card } from "@/components/ui";
import { IconBoost } from "@/components/icons";
import { resolveCatalog } from "@/lib/boost/catalog";
import { activeBoostProvider, boostProviderInfo } from "@/lib/boost/provider";
import { listBoostOrders, refreshUserBoosts } from "@/lib/boost/orders";
import { BoostForm } from "./boost-form";
import { BoostOrders } from "./boost-orders";
import { Breadcrumb } from "@/components/breadcrumb";

export const metadata: Metadata = { title: "Boost réseaux sociaux" };
export const maxDuration = 60;

export default async function BoostPage() {
  const user = await requireUser();
  await refreshUserBoosts(user.id);
  const orders = await listBoostOrders(user.id, 20);

  /* Catalogue « live » : les services que le fournisseur ACTIF sait livrer, et
     eux seuls. Un palier sans offre chez ce panel (commentaires Facebook,
     partages Telegram chez AccKit) disparaît d'ici tout seul — mieux vaut un
     service absent qu'un service affiché qui échoue à la commande. */
  const provider = activeBoostProvider();
  const live = resolveCatalog(provider);
  const configured = Boolean(boostProviderInfo(provider).apiKey) && live.length > 0;

  return (
    <div className="space-y-6">
      <Breadcrumb current="Boost réseaux" />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Boost réseaux sociaux
        </h1>
        <p className="text-muted">
          Followers, j&apos;aime et vues pour TikTok, Instagram, Facebook et
          plus — payés avec ton solde.
        </p>
      </div>

      {configured ? (
        <BoostForm catalog={live} balance={user.balance} />
      ) : (
        <Card className="p-8 text-center">
          <IconBoost className="mx-auto h-10 w-10 text-muted" />
          <p className="mt-3 font-semibold">Boost bientôt disponible</p>
          <p className="mt-1 text-sm text-muted">
            Cette section est en cours d&apos;activation. Reviens très vite.
          </p>
        </Card>
      )}

      {/* Mes commandes */}
      <Card className="p-5">
        <h2 className="mb-4 font-semibold">Mes commandes</h2>
        <BoostOrders
          orders={orders.map((o) => ({
            id: o.id,
            serviceLabel: o.serviceLabel,
            quantity: o.quantity,
            priceXof: o.priceXof,
            status: o.status,
            createdAt: o.createdAt.toISOString(),
            startCount: o.startCount ?? null,
            remains: o.remains ?? null,
          }))}
        />
      </Card>
    </div>
  );
}
