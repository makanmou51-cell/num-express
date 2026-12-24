"use client";

import { useActionState } from "react";
import { Alert, Input, Label } from "@/components/ui";
import { PasswordField } from "@/components/password-field";
import { SubmitButton } from "@/components/submit-button";
import { IconCheckCircle } from "@/components/icons";
import {
  updateNameAction,
  changePasswordAction,
  resendVerificationAction,
} from "@/app/(app)/actions";
import type { ActionState } from "@/lib/forms";

/** Modifier le nom affiché. */
export function NameForm({ initialName }: { initialName: string }) {
  const [state, formAction] = useActionState<ActionState, FormData>(
    updateNameAction,
    undefined,
  );

  return (
    <form action={formAction} className="space-y-3">
      {state?.error && <Alert variant="error">{state.error}</Alert>}
      {state?.success && <Alert variant="success">{state.success}</Alert>}
      <div>
        <Label htmlFor="name">Nom affiché</Label>
        <Input
          id="name"
          name="name"
          defaultValue={initialName}
          placeholder="Votre nom"
          autoComplete="name"
          maxLength={80}
          required
        />
      </div>
      <SubmitButton
        variant="outline"
        className="w-full sm:w-auto"
        pendingLabel="Enregistrement…"
      >
        Enregistrer le nom
      </SubmitButton>
    </form>
  );
}

/** Changer le mot de passe (client connecté : il fournit l'ancien). */
export function PasswordForm() {
  const [state, formAction] = useActionState<ActionState, FormData>(
    changePasswordAction,
    undefined,
  );

  return (
    <form action={formAction} className="space-y-4">
      {state?.error && <Alert variant="error">{state.error}</Alert>}
      {state?.success && <Alert variant="success">{state.success}</Alert>}
      <PasswordField
        id="currentPassword"
        name="currentPassword"
        label="Mot de passe actuel"
        autoComplete="current-password"
      />
      <PasswordField
        id="newPassword"
        name="newPassword"
        label="Nouveau mot de passe"
        autoComplete="new-password"
        showRule
      />
      <SubmitButton
        variant="primary"
        className="w-full sm:w-auto"
        pendingLabel="Modification…"
      >
        Modifier le mot de passe
      </SubmitButton>
    </form>
  );
}

/**
 * État de vérification de l'e-mail + renvoi du lien si besoin.
 * Vérifié → pastille verte. Non vérifié → bouton « Renvoyer le lien ».
 */
export function EmailVerify({
  email,
  verified,
}: {
  email: string;
  verified: boolean;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    resendVerificationAction,
    undefined,
  );
  const sent = Boolean(state?.success);

  if (verified) {
    return (
      <p className="flex items-center gap-2 text-sm font-medium text-success">
        <IconCheckCircle className="h-5 w-5 shrink-0" />
        Adresse vérifiée
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {state?.error && <Alert variant="error">{state.error}</Alert>}
      {sent ? (
        <Alert variant="success">
          Lien de confirmation renvoyé à {email}. Pensez à regarder dans vos
          spams et l&apos;onglet Promotions.
        </Alert>
      ) : (
        <p className="text-sm text-muted">
          Votre adresse n&apos;est pas encore confirmée. La confirmation est
          nécessaire pour acheter.
        </p>
      )}
      {!sent && (
        <form action={formAction}>
          <SubmitButton
            variant="accent"
            className="w-full sm:w-auto"
            pendingLabel="Envoi…"
            disabled={pending}
          >
            Renvoyer le lien de confirmation
          </SubmitButton>
        </form>
      )}
    </div>
  );
}
