import Link from "next/link";

/**
 * Fil d'Ariane en haut d'une page outil : 🏠 › Nos outils › [page courante]
 * (façon VirtualTools). Les deux premiers maillons ramènent au tableau de bord
 * (= la grille d'outils), pour revenir aux outils en un clic.
 */

const CRUMB =
  "flex items-center gap-1.5 rounded-md px-1.5 py-1 transition-colors hover:bg-gray-100 hover:text-foreground";

function Chevron() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4 text-muted/70"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

export function Breadcrumb({ current }: { current: string }) {
  return (
    <nav
      aria-label="Fil d'Ariane"
      className="flex flex-wrap items-center gap-0.5 text-sm text-muted"
    >
      <Link href="/dashboard" aria-label="Accueil" className={CRUMB}>
        <svg
          viewBox="0 0 24 24"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m3 11 9-8 9 8" />
          <path d="M5 10v9a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1v-9" />
        </svg>
      </Link>

      <Chevron />

      <Link href="/dashboard" className={CRUMB}>
        <svg
          viewBox="0 0 24 24"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </svg>
        Nos outils
      </Link>

      <Chevron />

      <span className="px-1.5 font-medium text-foreground">{current}</span>
    </nav>
  );
}
