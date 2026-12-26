import { requireUser } from "@/lib/auth";
import { TrackOnce } from "@/components/track-once";
import { PushOptIn } from "@/components/push-optin";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { listActivations, refundExpiredForUser } from "@/lib/activations";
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
