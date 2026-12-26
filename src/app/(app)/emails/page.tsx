import Link from "next/link";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import {
  EMAILS_ENABLED,
  POPULAR_SITES,
  getEmailDomains,
  isValidSite,
  normalizeSite,
  listEmailActivations,
  type EmailDomainOffer,
} from "@/lib/emails";
import { Alert, Card } from "@/components/ui";
import { formatXof } from "@/lib/pricing";
import { SitePicker } from "./site-picker";
import { DomainList } from "./domain-list";
import { Breadcrumb } from "@/components/breadcrumb";

// Le catalogue de domaines fait un appel réseau : on laisse de la marge.
export const maxDuration = 30;
export const metadata: Metadata = { title: "Adresse e-mail jetable" };

type Search = { site?: string; error?: string };

/** Petite pastille d'état d'une adresse e-mail. */
function StatusPill({ status }: { status: string }) {
  const map: Record<string, { cls: string; label: string }> = {
    WAITING: { cls: "bg-amber-50 text-amber-700", label: "En attente" },
    RECEIVED: { cls: "bg-green-50 text-green-700", label: "Message reçu" },
    CANCELLED: { cls: "bg-gray-100 text-gray-600", label: "Remboursé" },
  };
  const s = map[status] ?? map.CANCELLED;
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${s.cls}`}
    >
      {s.label}
    </span>
  );
}

export default async function EmailsPage({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const { site: rawSite, error } = await searchParams;
  const user = await requireUser();

  if (!EMAILS_ENABLED) {
    return (
      <Alert variant="info">
        Les adresses e-mail jetables ne sont pas disponibles actuellement.
      </Alert>
    );
  }

  const site = rawSite ? normalizeSite(rawSite) : "";
  const siteValid = site !== "" && isValidSite(site);

  let offers: EmailDomainOffer[] = [];
  let loadError: string | null = null;
  if (siteValid) {
    try {
      offers = await getEmailDomains(site);
    } catch (e) {
      loadError = (e as Error).message;
    }
  }

  const recent = await listEmailActivations(user.id);

  return (
    <div className="space-y-5">
      <Breadcrumb current="Adresse e-mail" />
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Adresse e-mail jetable</h1>
          <p className="text-sm text-muted">
            Recevez un code de vérification par e-mail, sans donner votre vraie
            adresse.
          </p>
        </div>
        <span className="shrink-0 text-sm text-muted">
          Solde :{" "}
          <strong className="text-foreground">{formatXof(user.balance)}</strong>
        </span>
      </div>

      <Card className="border-primary/30 bg-primary/5 p-4 text-sm">
        <strong className="text-primary">Comment ça marche ?</strong> Choisissez
        le site où vous allez vous inscrire, prenez une adresse, saisissez-la sur
        le site : le mail de vérification arrive ici automatiquement.
      </Card>

      {error && <Alert variant="error">{error}</Alert>}

      {/* 1. Site */}
      <section className="space-y-2">
        <p className="text-sm font-semibold uppercase tracking-wide text-muted">
          1. Pour quel site ?
        </p>
        <SitePicker sites={POPULAR_SITES} active={site} />
      </section>

      {/* 2. Domaines (après choix du site) */}
      {siteValid && (
        <section className="space-y-2">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted">
            2. Adresse —
            <span className="normal-case text-foreground">{site}</span>
          </p>
          {loadError && (
            <Alert variant="error">
              Impossible de charger les adresses : {loadError}
            </Alert>
          )}
          {!loadError && offers.length === 0 ? (
            <Card className="p-6 text-center text-muted">
              <p className="font-medium text-foreground">
                Aucune adresse disponible pour {site}.
              </p>
              <p className="mt-1 text-sm">
                Essayez un autre site, ou réessayez dans un instant.
              </p>
            </Card>
          ) : (
            !loadError && (
              <DomainList
                site={site}
                userBalance={user.balance}
                offers={offers.map((o) => ({
                  domain: o.domain,
                  count: o.count,
                  priceXof: o.priceXof,
                }))}
              />
            )
          )}
        </section>
      )}

      {/* Mes adresses récentes */}
      {recent.length > 0 && (
        <section className="space-y-2">
          <p className="text-sm font-semibold uppercase tracking-wide text-muted">
            Mes adresses
          </p>
          <div className="divide-y overflow-hidden rounded-2xl border border-border bg-card">
            {recent.map((r) => (
              <Link
                key={r.id}
                href={`/emails/${r.id}`}
                className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-gray-50 active:bg-gray-100"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">
                    {r.address || `@${r.domain}`}
                  </p>
                  <p className="truncate text-xs text-muted">{r.site}</p>
                </div>
                <StatusPill status={r.status} />
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Rappel d'usage honnête (règle HeroSMS). */}
      <p className="px-1 text-center text-xs text-muted">
        Interdit pour les sites gouvernementaux, les banques et la fraude aux
        programmes d&apos;affiliation.
      </p>
    </div>
  );
}
