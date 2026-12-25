"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui";
import { CopyField } from "@/components/copy-field";

type EmailState = {
  status: string; // WAITING | RECEIVED | CANCELLED
  address: string;
  code: string | null;
  message: string | null;
};

export function EmailLive({
  id,
  initial,
}: {
  id: string;
  initial: EmailState;
}) {
  const router = useRouter();
  const [state, setState] = useState<EmailState>(initial);
  const waiting = state.status === "WAITING";

  const poll = useCallback(async () => {
    try {
      const res = await fetch(`/api/emails/${id}/status`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as Partial<EmailState>;
      setState((p) => ({ ...p, ...data }));
    } catch {
      /* on réessaiera */
    }
  }, [id]);

  useEffect(() => {
    if (!waiting) {
      router.refresh();
      return;
    }
    const t = setInterval(poll, 5000);
    return () => clearInterval(t);
  }, [waiting, poll, router]);

  return (
    <Card className="space-y-5 p-6">
      <div className="flex items-center justify-between">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
            state.status === "RECEIVED"
              ? "bg-green-100 text-green-700"
              : waiting
                ? "bg-amber-100 text-amber-700"
                : "bg-gray-100 text-gray-600"
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              state.status === "RECEIVED"
                ? "bg-green-500"
                : waiting
                  ? "animate-pulse bg-amber-500"
                  : "bg-gray-400"
            }`}
          />
          {state.status === "RECEIVED"
            ? "Message reçu"
            : waiting
              ? "En attente"
              : "Remboursé"}
        </span>
      </div>

      {/* L'adresse à saisir sur le site : c'est le produit acheté. */}
      {state.address && (
        <CopyField
          label="Votre adresse e-mail"
          value={state.address}
          grouped={false}
          size="lg"
        />
      )}

      {/* Le code reçu (si HeroSMS a su l'extraire). Masqué des enregistrements. */}
      {state.code && (
        <div data-clarity-mask="true">
          <CopyField
            label="Code reçu"
            value={state.code}
            tone="success"
            grouped={false}
            size="lg"
          />
        </div>
      )}

      {/* Le mail complet reçu (utile quand il n'y a pas de code isolé, ou pour
          un lien de confirmation). */}
      {state.message ? (
        <div className="space-y-1.5" data-clarity-mask="true">
          <p className="text-sm font-semibold text-muted">Message reçu</p>
          <div className="whitespace-pre-wrap break-words rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-900/90">
            {state.message}
          </div>
        </div>
      ) : waiting ? (
        <div className="flex items-center gap-3 rounded-xl border bg-gray-50 p-4">
          <span className="h-3 w-3 animate-pulse rounded-full bg-amber-500" />
          <p className="text-sm text-muted">
            En attente du message… Saisissez cette adresse sur le site ; le mail
            de vérification s&apos;affichera ici automatiquement (gardez cette
            page ouverte).
          </p>
        </div>
      ) : state.status === "CANCELLED" ? (
        <p className="rounded-xl border bg-gray-50 p-4 text-sm text-muted">
          Aucun message reçu : vous avez été remboursé sur votre solde.
        </p>
      ) : null}
    </Card>
  );
}
