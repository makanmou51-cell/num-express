import Link from "next/link";

/**
 * Grille « Nos outils » façon tuiles (comme HeroSMS / VirtualTools) : chaque
 * offre est une tuile blanche avec une icône 3D colorée (dégradés + reflets +
 * ombre portée, dessinées à la main en SVG) et son nom dessous.
 *
 * Les tuiles e-mail et location n'apparaissent que si le fournisseur actif les
 * permet (HeroSMS), comme sur leurs pages respectives.
 */

const SHADOW = "drop-shadow(0 7px 9px rgba(16,26,21,.18))";

function Tile({
  href,
  name,
  badge,
  children,
}: {
  href: string;
  name: string;
  badge?: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="group relative flex min-h-[150px] flex-col items-center justify-center gap-3.5 rounded-2xl border border-border bg-card p-6 text-center transition-all hover:-translate-y-0.5 hover:border-primary/60 hover:shadow-lg hover:shadow-primary/5"
    >
      {children}
      <span className="text-sm font-semibold leading-tight">{name}</span>
      {badge && (
        <span className="absolute bottom-3 left-3 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
          {badge}
        </span>
      )}
    </Link>
  );
}

/* ───────────────────────── Icônes 3D (SVG) ───────────────────────── */

function SimIcon() {
  return (
    <svg width="52" height="52" viewBox="0 0 48 48" style={{ filter: SHADOW }} aria-hidden="true">
      <defs>
        <linearGradient id="tg-sim" x1=".2" y1="0" x2=".8" y2="1">
          <stop offset="0" stopColor="#6ee695" />
          <stop offset="1" stopColor="#1b9b52" />
        </linearGradient>
      </defs>
      <path d="M13 5h12l11 11v23a4 4 0 0 1-4 4H13a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4Z" fill="url(#tg-sim)" />
      <path d="M25 5l11 11h-7a4 4 0 0 1-4-4V5Z" fill="#ffffff" opacity=".28" />
      <rect x="15" y="22" width="18" height="15" rx="3.5" fill="#ffe7a6" />
      <path d="M24 22v15M15 29.5h18" stroke="#cf8f1f" strokeWidth="1.5" />
      <rect x="13" y="7" width="12" height="7" rx="3" fill="#ffffff" opacity=".22" />
    </svg>
  );
}

function MailIcon() {
  return (
    <svg width="52" height="52" viewBox="0 0 48 48" style={{ filter: SHADOW }} aria-hidden="true">
      <defs>
        <linearGradient id="tg-env" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6aa6ff" />
          <stop offset="1" stopColor="#2f6fed" />
        </linearGradient>
      </defs>
      <rect x="6" y="12" width="36" height="25" rx="6" fill="url(#tg-env)" />
      <path d="M8 16l16 11 16-11" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" opacity=".92" />
      <rect x="6" y="12" width="36" height="9" rx="6" fill="#fff" opacity=".18" />
      <circle cx="38" cy="13" r="7.5" fill="#22c55e" stroke="#fff" strokeWidth="2.2" />
    </svg>
  );
}

function PhoneClockIcon() {
  return (
    <svg width="52" height="52" viewBox="0 0 48 48" style={{ filter: SHADOW }} aria-hidden="true">
      <defs>
        <linearGradient id="tg-pho" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#9b8bf4" />
          <stop offset="1" stopColor="#6246e5" />
        </linearGradient>
      </defs>
      <rect x="11" y="4" width="22" height="40" rx="5.5" fill="url(#tg-pho)" />
      <rect x="14.5" y="9" width="15" height="25" rx="2.5" fill="#fff" opacity=".92" />
      <rect x="11" y="5.5" width="22" height="9" rx="5" fill="#fff" opacity=".18" />
      <circle cx="35" cy="34" r="9.5" fill="#ff9d3a" stroke="#fff" strokeWidth="2.4" />
      <path d="M35 29.5v5l3.2 2" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function RocketIcon() {
  return (
    <svg width="52" height="52" viewBox="0 0 48 48" style={{ filter: SHADOW }} aria-hidden="true">
      <defs>
        <linearGradient id="tg-rk" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#c3ccd8" />
        </linearGradient>
        <linearGradient id="tg-fl" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffd23f" />
          <stop offset="1" stopColor="#f2622e" />
        </linearGradient>
      </defs>
      <path d="M24 3c6.2 4.2 9.5 11.4 9.5 20l-3.8 5h-11.4l-3.8-5C14.5 14.4 17.8 7.2 24 3Z" fill="url(#tg-rk)" />
      <path d="M24 3c3 2.2 5.2 5.3 6.6 9.2C27.9 10.6 26 10 24 10s-3.9.6-6.6 2.2C18.8 8.3 21 5.2 24 3Z" fill="#fff" opacity=".5" />
      <circle cx="24" cy="18" r="4.2" fill="#2f6fed" />
      <path d="M14.5 24.5l-5 3.2 2.2 6.3 5.2-4.2Z" fill="#ef5a2a" />
      <path d="M33.5 24.5l5 3.2-2.2 6.3-5.2-4.2Z" fill="#ef5a2a" />
      <path d="M19.5 33.5h9l-4.5 9.5Z" fill="url(#tg-fl)" />
    </svg>
  );
}

function AccountsIcon() {
  return (
    <svg width="52" height="52" viewBox="0 0 48 48" style={{ filter: SHADOW }} aria-hidden="true">
      <defs>
        <linearGradient id="tg-id" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#cf86ec" />
          <stop offset="1" stopColor="#9333ea" />
        </linearGradient>
      </defs>
      <rect x="5" y="9" width="38" height="29" rx="6.5" fill="url(#tg-id)" />
      <rect x="5" y="9" width="38" height="10" rx="6.5" fill="#fff" opacity=".18" />
      <circle cx="17" cy="23.5" r="5.2" fill="#fff" />
      <path d="M9.5 33.5c1.3-3.2 4.2-4.8 7.5-4.8s6.2 1.6 7.5 4.8Z" fill="#fff" />
      <rect x="28" y="19.5" width="11" height="3.2" rx="1.6" fill="#fff" opacity=".95" />
      <rect x="28" y="26" width="8" height="3.2" rx="1.6" fill="#fff" opacity=".7" />
    </svg>
  );
}

function GiftIcon() {
  return (
    <svg width="52" height="52" viewBox="0 0 48 48" style={{ filter: SHADOW }} aria-hidden="true">
      <defs>
        <linearGradient id="tg-gift" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffd27a" />
          <stop offset="1" stopColor="#f59e0b" />
        </linearGradient>
      </defs>
      <rect x="9" y="19" width="30" height="23" rx="4" fill="url(#tg-gift)" />
      <rect x="6" y="13" width="36" height="9" rx="3.5" fill="#fbbf24" />
      <rect x="6" y="13" width="36" height="4" rx="2" fill="#fff" opacity=".28" />
      <path d="M24 13c-2.5-6.5-10-5.5-10 0 0 3.2 6 3.8 10 0Z" fill="#ef9f0b" />
      <path d="M24 13c2.5-6.5 10-5.5 10 0 0 3.2-6 3.8-10 0Z" fill="#ef9f0b" />
      <rect x="21" y="13" width="6" height="29" fill="#fff" opacity=".5" />
    </svg>
  );
}

export function ToolGrid({
  showEmail,
  showLocation,
}: {
  showEmail: boolean;
  showLocation: boolean;
}) {
  return (
    <section className="rounded-2xl border border-border bg-card p-5">
      <div className="mb-4 flex items-center gap-2 px-1">
        <svg
          viewBox="0 0 24 24"
          className="h-[18px] w-[18px] text-primary"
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
        <h2 className="text-sm font-bold">Nos outils</h2>
      </div>

      <div className="grid gap-3.5 [grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]">
        <Tile href="/buy" name="Numéro virtuel">
          <SimIcon />
        </Tile>
        {showEmail && (
          <Tile href="/emails" name="Adresse e-mail" badge="Nouveau">
            <MailIcon />
          </Tile>
        )}
        {showLocation && (
          <Tile href="/location" name="Location de numéro">
            <PhoneClockIcon />
          </Tile>
        )}
        <Tile href="/boost" name="Boost réseaux">
          <RocketIcon />
        </Tile>
        <Tile href="/comptes" name="Comptes réseaux">
          <AccountsIcon />
        </Tile>
        <Tile href="/affiliate" name="Parrainage">
          <GiftIcon />
        </Tile>
      </div>
    </section>
  );
}
