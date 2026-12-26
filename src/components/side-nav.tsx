"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "@/components/logo";
import { logoutAction } from "@/app/(auth)/actions";

/**
 * Barre latérale (bureau/tablette uniquement — `hidden md:flex`), façon
 * VirtualTools : logo, carte utilisateur (avatar + nom + e-mail + solde), menu
 * vertical à icônes avec l'item actif surligné, déconnexion, langue.
 *
 * Sur téléphone (≈100 % des clients), elle est masquée : on garde le menu du
 * bas (`BottomNav`) et le tiroir `MobileNav` du header.
 */

type Item = { href: string; label: string; icon: React.ReactNode };

const ICON = "h-[19px] w-[19px] shrink-0";

const ITEMS: Item[] = [
  {
    href: "/dashboard",
    label: "Tableau de bord",
    icon: (
      <svg viewBox="0 0 24 24" className={ICON} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </svg>
    ),
  },
  {
    href: "/numbers",
    label: "Mes numéros",
    icon: (
      <svg viewBox="0 0 24 24" className={ICON} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="6" y="2" width="12" height="20" rx="2.5" />
        <path d="M11 18h2" />
      </svg>
    ),
  },
  {
    href: "/wallet",
    label: "Recharge",
    icon: (
      <svg viewBox="0 0 24 24" className={ICON} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="6" width="18" height="13" rx="2.5" />
        <path d="M16 12h.01M3 10h18" />
      </svg>
    ),
  },
  {
    href: "/affiliate",
    label: "Parrainage",
    icon: (
      <svg viewBox="0 0 24 24" className={ICON} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="9" cy="8" r="3" />
        <path d="M3 20c.6-3 3-4.5 6-4.5S14.4 17 15 20" />
        <path d="M16 5.2a3 3 0 0 1 0 5.6M18 20c-.3-2-1.3-3.4-3-4" />
      </svg>
    ),
  },
  {
    href: "/compte",
    label: "Mon compte",
    icon: (
      <svg viewBox="0 0 24 24" className={ICON} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="8" r="4" />
        <path d="M4 20c0-3.3 3.6-6 8-6s8 2.7 8 6" />
      </svg>
    ),
  },
];

export function SideNav({
  name,
  email,
  balanceLabel,
  initial,
  isAdmin,
}: {
  name: string;
  email: string;
  balanceLabel: string;
  initial: string;
  isAdmin: boolean;
}) {
  const pathname = usePathname();
  const isActive = (href: string) =>
    pathname === href || pathname.startsWith(`${href}/`);

  const linkClass = (href: string) =>
    `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
      isActive(href)
        ? "bg-primary/10 text-primary"
        : "text-muted hover:bg-gray-50 hover:text-foreground"
    }`;

  return (
    <aside className="hidden border-r border-border bg-white p-3.5 md:sticky md:top-0 md:flex md:h-screen md:w-64 md:shrink-0 md:flex-col md:gap-4 md:self-start md:overflow-y-auto">
      <Link href="/dashboard" className="px-1.5 py-1">
        <Logo />
      </Link>

      {/* Carte utilisateur */}
      <div className="rounded-2xl border border-border bg-gray-50 p-3.5">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-white">
            {initial}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{name}</p>
            <p className="truncate text-xs text-muted">{email}</p>
          </div>
        </div>
        <div className="my-3 h-px bg-border" />
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wide text-muted">
            Solde
          </span>
          <span className="text-sm font-bold tabular-nums">{balanceLabel}</span>
        </div>
      </div>

      {/* Menu */}
      <nav className="flex flex-col gap-1">
        {ITEMS.map((it) => (
          <Link
            key={it.href}
            href={it.href}
            aria-current={isActive(it.href) ? "page" : undefined}
            className={linkClass(it.href)}
          >
            {it.icon}
            {it.label}
          </Link>
        ))}

        {isAdmin && (
          <Link
            href="/admin"
            aria-current={isActive("/admin") ? "page" : undefined}
            className={linkClass("/admin")}
          >
            <svg viewBox="0 0 24 24" className={ICON} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3l8 3v5c0 5-3.4 8.5-8 10-4.6-1.5-8-5-8-10V6z" />
            </svg>
            Espace admin
          </Link>
        )}

        <form action={logoutAction}>
          <button
            type="submit"
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-red-600 transition-colors hover:bg-red-50"
          >
            <svg viewBox="0 0 24 24" className={ICON} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
            </svg>
            Déconnexion
          </button>
        </form>
      </nav>

      {/* Langue (num express est en français) */}
      <div className="mt-auto">
        <div className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2.5 text-sm text-muted">
          <span>Langue</span>
          <span className="flex items-center gap-2 font-semibold text-foreground">
            <svg width="18" height="13" viewBox="0 0 18 12" className="rounded-[2px] ring-1 ring-black/10" aria-hidden="true">
              <rect width="6" height="12" fill="#2b4a9b" />
              <rect x="6" width="6" height="12" fill="#ffffff" />
              <rect x="12" width="6" height="12" fill="#e1000f" />
            </svg>
            Français
          </span>
        </div>
      </div>
    </aside>
  );
}
