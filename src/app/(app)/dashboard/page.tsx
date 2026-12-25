import { requireUser } from "@/lib/auth";
import { TrackOnce } from "@/components/track-once";
import { PushOptIn } from "@/components/push-optin";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { listActivations, refundExpiredForUser } from "@/lib/activations";
import { Alert, Card, ButtonLink } from "@/components/ui";
import { ServiceIcon } from "@/components/service-icon";
import { formatXof } from "@/lib/pricing";
import { VerifyBanner } from "@/components/verify-banner";
import { RecentActivations } from "./recent-activations";
import Link from "next/link";

/* Vrais logos officiels (ServiceIcon / Simple Icons) en pile façon « apps » :
   le client reconnaît les marques d'un coup d'œil — fini les pictogrammes
   génériques en carrés teintés. */
function BrandStack({
  codes,
  size = "h-9 w-9",
}: {
  codes: string[];
  size?: string;
}) {
  return (
    <span className="flex -space-x-2">
      {codes.map((c) => (
        <ServiceIcon key={c} code={c} className={`${size} ring-2 ring-white`} />
      ))}
    </span>
  );
}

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
    <div className="space-y-6">
      {error && <Alert variant="error">{error}</Alert>}
      {/* Conversion « inscription terminee » : ne se declenche qu'au premier
          passage apres l'inscription (?bienvenue=1), une seule fois. Sans ce
          rendu, le pixel Meta/TikTok ne comptait AUCUNE inscription. */}
      {bienvenue && <TrackOnce event="CompleteRegistration" />}

      {/* Recrutement d abonnés aux notifications. Ne declenche rien tout
          seul : la demande du navigateur n arrive qu au clic. */}
      <PushOptIn variant="banner" />
      {!user.emailVerifiedAt && (
        <VerifyBanner
          email={user.email}
          blocking={env.requireEmailVerification}
        />
      )}

      {/* Mobile : TOUT tient sans scroll — solde compact puis les 3 services
          en raccourcis d'une ligne. Les grandes cartes n'arrivent qu'à
          partir de sm. */}
      <div className="grid gap-2 sm:hidden">
        <div className="overflow-hidden rounded-2xl bg-[#06241A] p-4 text-white">
          <p className="text-sm text-white/70">
            Bonjour{user.name ? ` ${user.name}` : ""} · Solde disponible
          </p>
          <div className="mt-1 flex items-center justify-between gap-3">
            <p className="text-2xl font-semibold tabular-nums tracking-tight">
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
        <QuickRow
          icons={["wa", "tg", "go"]}
          title="Acheter un numéro"
          desc="Code SMS en quelques secondes"
          href="/buy"
        />
        <QuickRow
          icons={["lf", "ig", "fb"]}
          title="Boost réseaux"
          desc="Followers, likes et vues"
          href="/boost"
        />
        <QuickRow
          icons={["fb", "lf", "ig"]}
          title="Comptes réseaux sociaux"
          desc="TikTok, Facebook Europe, Instagram"
          href="/comptes"
        />
      </div>

      {/* Tablette et PC : quatre cartes sur une ligne, boutons compacts,
          une couleur par service (orange = numéro, vert = boost,
          violet = comptes). */}
      <div className="hidden gap-4 sm:grid sm:grid-cols-2 lg:grid-cols-4">
        {/* Solde — carte dégradée premium.
            La salutation « Bonjour X » est remontée DANS cette carte : en bloc
            séparé au-dessus, elle coûtait deux lignes de haut de page et
            repoussait les codes reçus hors du premier écran.
            Couleurs passées aux tokens (--primary-dark) : elles étaient
            écrites en dur, donc invisibles au reste du système. */}
        <div className="overflow-hidden rounded-2xl bg-[#06241A] p-4 text-white">
          <p className="text-sm text-white/70">
            Bonjour{user.name ? ` ${user.name}` : ""} · Solde disponible
          </p>
          <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">
            {formatXof(balance)}
          </p>
          <ButtonLink
            href="/wallet"
            size="sm"
            variant="outline"
            className="mt-3 border-transparent bg-white text-primary-dark hover:bg-white/90"
          >
            Recharger
          </ButtonLink>
        </div>

        {/* L'action qui fait gagner de l'argent : une seule par écran, en
            accent. Elle était en petit bouton vert aligné à gauche, identique
            à celui du boost — donc aucune ne ressortait. */}
        <QuickCard
          icons={["wa", "tg", "go"]}
          title="Acheter un numéro"
          desc="Code SMS en quelques secondes, ou numéro dédié en location."
          href="/buy"
          cta="Acheter un numéro"
          accent
        />

        <QuickCard
          icons={["lf", "ig", "fb"]}
          title="Boost réseaux"
          desc="Followers, likes et vues pour tes réseaux."
          href="/boost"
          cta="Booster"
          outline
        />

        <QuickCard
          icons={["fb", "lf", "ig"]}
          title="Comptes réseaux sociaux"
          desc="Comptes TikTok, Facebook Europe et Instagram, livrés immédiatement."
          href="/comptes"
          cta="Parcourir"
          outline
        />
      </div>

      {/* Adresse e-mail jetable — nouveau produit. Pleine largeur (tous écrans)
          pour ne pas casser la grille à 4 colonnes des cartes ci-dessus. */}
      <Link
        href="/emails"
        className="flex items-center gap-4 rounded-2xl border border-border bg-card p-4 transition-colors hover:bg-gray-50 active:bg-gray-100"
      >
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <svg
            viewBox="0 0 24 24"
            className="h-6 w-6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="3" y="5" width="18" height="14" rx="2" />
            <path d="m3 7 9 6 9-6" />
          </svg>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium">Adresse e-mail jetable</span>
          <span className="block text-sm text-muted">
            Reçois un code de vérification par e-mail, sans donner ta vraie
            adresse.
          </span>
        </span>
        <svg
          viewBox="0 0 24 24"
          className="h-5 w-5 shrink-0 text-muted"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m9 6 6 6-6 6" />
        </svg>
      </Link>

      {/* Parrainage — canal de croissance le moins cher et le moins risqué.
          Mis en avant ICI parce que la page /affiliate était invisible :
          personne ne la trouvait, donc personne ne partageait. */}
      <Link
        href="/affiliate"
        className="flex items-center gap-4 rounded-2xl border border-border bg-card p-4 transition-colors hover:bg-gray-50 active:bg-gray-100"
      >
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <svg
            viewBox="0 0 24 24"
            className="h-6 w-6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="3" y="8" width="18" height="4" rx="1" />
            <path d="M12 8v13M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7" />
            <path d="M12 8S10.5 3 8 3a2 2 0 0 0 0 4h4zM12 8s1.5-5 4-5a2 2 0 0 1 0 4h-4z" />
          </svg>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium">
            Parraine tes amis, gagne de l&apos;argent
          </span>
          <span className="block text-sm text-muted">
            Tu gagnes sur chacun de leurs achats — partage ton lien en 1 clic.
          </span>
        </span>
        <svg
          viewBox="0 0 24 24"
          className="h-5 w-5 shrink-0 text-muted"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m9 6 6 6-6 6" />
        </svg>
      </Link>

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

/* Raccourci d'une ligne (mobile) : logos + titre + description tronquée +
   chevron. Toute la ligne est le lien — la cible tactile fait ~64 px. */
function QuickRow({
  icons,
  title,
  desc,
  href,
}: {
  icons: string[];
  title: string;
  desc: string;
  href: string;
}) {
  return (
    <Link
      href={href}
      className="flex items-center gap-3 rounded-xl border border-border bg-white p-3 transition-colors active:bg-gray-50"
    >
      <BrandStack codes={icons} size="h-8 w-8" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{title}</span>
        <span className="block truncate text-xs text-muted">{desc}</span>
      </span>
      <svg
        viewBox="0 0 24 24"
        className="h-5 w-5 shrink-0 text-muted"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="m9 6 6 6-6 6" />
      </svg>
    </Link>
  );
}

function QuickCard({
  icons,
  title,
  desc,
  href,
  cta,
  outline = false,
  accent = false,
}: {
  icons: string[];
  title: string;
  desc: string;
  href: string;
  cta: string;
  outline?: boolean;
  /** Action dominante de l'écran : bouton orange. */
  accent?: boolean;
}) {
  return (
    <Card className="flex flex-col justify-between p-4">
      <div>
        <BrandStack codes={icons} />
        <p className="mt-3 font-medium">{title}</p>
        <p className="mt-1 text-sm text-muted">{desc}</p>
      </div>
      <ButtonLink
        href={href}
        size="sm"
        variant={accent ? "accent" : outline ? "outline" : "primary"}
        className="mt-3 w-full"
      >
        {cta}
      </ButtonLink>
    </Card>
  );
}
