import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { logoutAction } from "@/app/(auth)/actions";
import { Logo } from "@/components/logo";
import { ButtonLink } from "@/components/ui";
import { MobileNav } from "@/components/mobile-nav";
import { BottomNav } from "@/components/bottom-nav";
import { SideNav } from "@/components/side-nav";
import { IconLogout } from "@/components/icons";
import { TawkIdentity } from "@/components/tawk-identity";
import { formatXof } from "@/lib/pricing";

// Pas d'emoji dans un libellé de navigation : il dépend de la police du
// téléphone et s'affiche en carré vide sur beaucoup d'Android d'entrée de gamme.
// Ce menu sert au tiroir mobile (MobileNav) ; sur grand écran, c'est SideNav.
const NAV = [
  { href: "/dashboard", label: "Tableau de bord" },
  { href: "/buy", label: "Acheter" },
  { href: "/numbers", label: "Mes numéros" },
  { href: "/boost", label: "Boost" },
  { href: "/comptes", label: "Comptes" },
  { href: "/wallet", label: "Solde" },
  { href: "/plus", label: "Plus" },
];

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();
  const balanceLabel = formatXof(user.balance);
  const initial = (
    user.name?.trim()?.[0] ??
    user.email[0] ??
    "?"
  ).toUpperCase();

  return (
    <div className="md:flex">
      {/* Donne un nom, un e-mail et un solde aux conversations Tawk : sans ça
          le support ne voit que « Visitor 48293 ». Rendu seulement ici, dans
          l'espace connecté, donc jamais pour un visiteur anonyme. */}
      <TawkIdentity
        email={user.email}
        name={user.name}
        soldeLabel={balanceLabel}
      />

      {/* Barre latérale — grand écran uniquement. */}
      <SideNav
        name={user.name ?? "Mon compte"}
        email={user.email}
        balanceLabel={balanceLabel}
        initial={initial}
        isAdmin={user.role === "ADMIN"}
      />

      {/* Colonne de droite (contenu). */}
      <div className="flex min-h-screen w-full flex-1 flex-col">
        {/* Header — téléphone uniquement (sur grand écran, c'est la sidebar). */}
        <header className="sticky top-0 z-30 border-b bg-white md:hidden">
          <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-3">
            <Link href="/dashboard">
              <Logo />
            </Link>
            <div className="flex items-center gap-2">
              <ButtonLink href="/wallet" variant="outline" size="sm">
                {balanceLabel}
              </ButtonLink>
              {/* Visible sans ouvrir le tiroir : celui au bas du menu ☰ était
                  introuvable. Même gabarit que le bouton hamburger (40×40). */}
              <form action={logoutAction}>
                <button
                  type="submit"
                  aria-label="Déconnexion"
                  title="Déconnexion"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg border bg-white text-foreground"
                >
                  <IconLogout className="h-5 w-5" />
                </button>
              </form>
              <MobileNav
                nav={NAV}
                isAdmin={user.role === "ADMIN"}
                balanceLabel={balanceLabel}
                userName={user.name ?? "vous"}
              />
            </div>
          </div>
        </header>

        {/* pb-24 sur téléphone : sans cette réserve, le bas de chaque page passe
            sous la barre d'onglets fixe et devient inatteignable. */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-6 sm:pt-8 md:px-6 md:pb-10 md:pt-8">
          {children}
        </main>

        <BottomNav />
      </div>
    </div>
  );
}
