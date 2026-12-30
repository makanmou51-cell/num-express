import { requireUser } from "@/lib/auth";
import { TrackOnce } from "@/components/track-once";
import { PushOptIn } from "@/components/push-optin";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { listActivations, refundExpiredForUser } from "@/lib/activations";
import { reconcilePendingTopups } from "@/lib/payments";
import { EMAILS_ENABLED } from "@/lib/emails";
import { RENTALS_ENABLED } from "@/lib/rentals";
import { Alert, Card, ButtonLink } from "@/components/ui";
import { formatXof } from "@/lib/pricing";
import { VerifyBanner } from "@/components/verify-banner";
import { RecentActivations } from "./recent-activations";
import { ToolGrid } from "./tool-grid";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; bienvenue?: string }>;
}) {
  const user = await requireUser();
  const { error, bienvenue } = await searchParams;
  /* Le client a peut-etre paye sans etre credite : le webhook du prestataire
     peut se perdre, et la tache de fond ne passe qu'a 3 h 30 du matin. On
     verifie ICI parce que le tableau de bord est la page ou le client atterrit
     en revenant — sinon il doit penser a ouvrir le Portefeuille.
     Incident reel du 2026-12-30 : 5 000 F encaisses par LeekPay a 18 h 06, le
     client n'a pas rafraichi sa page, il est venu se plaindre et il a fallu le
     crediter a la main.
     Cout quasi nul : la fonction commence par chercher les recharges PENDING
     en base ; sans aucune en attente — le cas de presque toutes les visites —
     elle n'appelle meme pas le prestataire. Elle se borne en plus a 8 recharges
     et 12 secondes, donc elle ne peut pas retenir l'affichage. */
  try {
    await reconcilePendingTopups(user.id);
  } catch {
    /* Prestataire injoignable : on n'empeche pas le tableau de bord de
       s'afficher. Le client sera repris au prochain passage ou par le cron. */
  }
  // Rembourse les numéros expirés sans code, puis relit le solde à jour.
  await refundExpiredForUser(user.id);
  const fresh = await prisma.user.findUnique({
    where: { id: user.id },
    select: { balance: true },
  });
  const balance = fresh?.balance ?? user.balance;
  // On en récupère plus que 5 : le filtre « Actives » masque les annulées.
  const recent = (await listActivations(user.id, 20)) ?? [];

  return (
    <div className="space-y-5">
      {error && <Alert variant="error">{error}</Alert>}
      {/* Conversion « inscription terminée » : une seule fois après l'inscription. */}
      {bienvenue && <TrackOnce event="CompleteRegistration" />}

      {/* Recrutement d'abonnés aux notifications (la demande n'arrive qu'au clic). */}
      <PushOptIn variant="banner" />
      {!user.emailVerifiedAt && (
        <VerifyBanner
          email={user.email}
          blocking={env.requireEmailVerification}
        />
      )}

      {/* Solde — bandeau pleine largeur, puis la grille d'outils. */}
      <div className="overflow-hidden rounded-2xl bg-[#06241A] p-4 text-white sm:p-5">
        <p className="text-sm text-white/70">
          Bonjour{user.name ? ` ${user.name}` : ""} · Solde disponible
        </p>
        <div className="mt-1 flex items-center justify-between gap-3">
          <p className="text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl">
            {formatXof(balance)}
          </p>
          <ButtonLink
            href="/wallet"
            size="sm"
            variant="outline"
            className="border-transparent bg-white text-primary-dark hover:bg-white/90"
          >
            Recharger
          </ButtonLink>
        </div>
      </div>

      {/* Nos outils — chaque offre est une tuile à icône 3D. */}
      <ToolGrid showEmail={EMAILS_ENABLED} showLocation={RENTALS_ENABLED} />

      {/* Codes récents */}
      <Card className="p-5">
        <RecentActivations
          activations={recent.map((a) => ({
            id: a.id,
            serviceCode: a.serviceCode,
            serviceName: a.serviceName,
            countryName: a.countryName,
            countryCode: a.countryCode,
            status: a.status,
            smsCode: a.smsCode,
            phoneNumber: a.phoneNumber,
            priceXof: a.priceXof,
            createdAt: a.createdAt.toISOString(),
          }))}
        />
      </Card>
    </div>
  );
}
