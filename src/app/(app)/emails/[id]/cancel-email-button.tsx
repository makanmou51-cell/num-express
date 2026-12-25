"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button } from "@/components/ui";
import { cancelEmailAction } from "../actions";

/**
 * Annulation + remboursement d'une adresse e-mail. Le serveur applique la règle
 * HeroSMS (fenêtre d'annulation, message déjà reçu) et renvoie un message clair
 * en cas de refus — on n'impose pas de minuterie côté client.
 */
export function CancelEmailButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  if (confirming) {
    return (
      <div className="space-y-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-4">
        <p className="font-semibold">Annuler cette adresse&nbsp;?</p>
        <p className="text-sm text-muted">
          Le montant payé revient immédiatement sur votre solde. C&apos;est
          possible tant qu&apos;aucun message n&apos;est encore arrivé.
        </p>
        {msg && <Alert variant="error">{msg}</Alert>}
        <div className="space-y-2">
          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={() => setConfirming(false)}
            disabled={pending}
          >
            Non, garder l&apos;adresse
          </Button>
          <Button
            type="button"
            variant="danger"
            className="w-full"
            disabled={pending}
            onClick={() => {
              setMsg(null);
              start(async () => {
                const r = await cancelEmailAction(id);
                if (r.ok) {
                  router.refresh();
                } else {
                  setMsg(r.message ?? "Annulation impossible.");
                }
              });
            }}
          >
            {pending ? (
              <>
                <span
                  className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
                  aria-hidden="true"
                />
                Annulation…
              </>
            ) : (
              "Oui, annuler et me rembourser"
            )}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-sm text-muted">
        Pas de message reçu&nbsp;? Vous pouvez annuler et être remboursé
        immédiatement, tant qu&apos;aucun message n&apos;est arrivé.
      </p>
      <Button
        type="button"
        variant="danger"
        className="w-full"
        onClick={() => setConfirming(true)}
      >
        Annuler &amp; être remboursé
      </Button>
    </div>
  );
}
