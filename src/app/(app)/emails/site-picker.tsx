"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui";

/** Normalisation légère côté client (le serveur re-normalise de toute façon). */
function clean(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .split("/")[0]
    .replace(/^www\./, "")
    .replace(/[^a-z0-9.-]/g, "");
}

export function SitePicker({
  sites,
  active,
}: {
  sites: { label: string; site: string }[];
  active: string;
}) {
  const router = useRouter();
  const [value, setValue] = useState("");

  const go = (site: string) => {
    const s = clean(site);
    if (s) router.push(`/emails?site=${encodeURIComponent(s)}`);
  };

  return (
    <div className="space-y-3">
      {/* Sites populaires */}
      <div className="flex flex-wrap gap-2">
        {sites.map((s) => {
          const on = s.site === active;
          return (
            <Link
              key={s.site}
              href={`/emails?site=${encodeURIComponent(s.site)}`}
              className={`rounded-xl border px-3.5 py-2 text-sm font-medium transition-colors ${
                on
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-card hover:border-primary/50"
              }`}
            >
              {s.label}
            </Link>
          );
        })}
      </div>

      {/* Saisie libre d'un autre site */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go(value);
        }}
        className="flex gap-2"
      >
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          placeholder="Autre site (ex. exemple.com)"
          className="min-h-11 w-full rounded-xl border border-border bg-white px-3 py-2.5 text-base transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20"
        />
        <Button type="submit" variant="outline" className="shrink-0">
          Chercher
        </Button>
      </form>
    </div>
  );
}
