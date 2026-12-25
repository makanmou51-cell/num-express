"use client";

import { ButtonLink } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { formatXof } from "@/lib/pricing";
import { buyEmailAction } from "./actions";

export type EmailDomainRow = {
  domain: string;
  count: number;
  priceXof: number;
};

export function DomainList({
  site,
  offers,
  userBalance,
}: {
  site: string;
  offers: EmailDomainRow[];
  userBalance: number;
}) {
  return (
    <div className="space-y-3">
      <p className="px-1 text-xs text-muted">
        {offers.length} domaine{offers.length > 1 ? "s" : ""} disponible
        {offers.length > 1 ? "s" : ""} — le domaine n&apos;a pas d&apos;importance,
        prenez le moins cher.
      </p>

      <div className="divide-y overflow-hidden rounded-2xl border border-border bg-card">
        {offers.map((o) => {
          const affordable = userBalance >= o.priceXof;
          return (
            <div
              key={o.domain}
              className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-gray-50 active:bg-gray-100"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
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
                  <rect x="3" y="5" width="18" height="14" rx="2" />
                  <path d="m3 7 9 6 9-6" />
                </svg>
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">@{o.domain}</p>
                <p className="text-xs text-muted">
                  {o.count.toLocaleString("fr-FR")} dispo
                </p>
              </div>
              <span className="shrink-0 font-bold">{formatXof(o.priceXof)}</span>
              {affordable ? (
                <form action={buyEmailAction} className="shrink-0">
                  <input type="hidden" name="site" value={site} />
                  <input type="hidden" name="domain" value={o.domain} />
                  <SubmitButton size="sm" pendingLabel="Achat…">
                    Obtenir
                  </SubmitButton>
                </form>
              ) : (
                <ButtonLink
                  href="/wallet"
                  size="sm"
                  variant="outline"
                  className="shrink-0"
                >
                  Recharger
                </ButtonLink>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
