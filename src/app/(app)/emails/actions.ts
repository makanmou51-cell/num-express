"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import {
  createEmailActivation,
  cancelEmailActivation,
  EmailError,
} from "@/lib/emails";
import { checkRateLimit } from "@/lib/rate-limit";

function isRedirectError(e: unknown): boolean {
  return (
    typeof e === "object" &&
    e !== null &&
    "digest" in e &&
    typeof (e as { digest?: unknown }).digest === "string" &&
    (e as { digest: string }).digest.startsWith("NEXT_REDIRECT")
  );
}

export async function buyEmailAction(formData: FormData): Promise<void> {
  const user = await requireUser();

  if (!(await checkRateLimit("purchase", user.id))) {
    redirect(
      `/emails?error=${encodeURIComponent("Trop de requêtes. Réessayez dans un instant.")}`,
    );
  }

  const site = String(formData.get("site") ?? "");
  const domain = String(formData.get("domain") ?? "");
  if (!site || !domain) {
    redirect(`/emails?error=${encodeURIComponent("Sélection invalide.")}`);
  }

  try {
    const row = await createEmailActivation(user.id, site, domain);
    redirect(`/emails/${row.id}`);
  } catch (e) {
    if (isRedirectError(e)) throw e;
    const msg =
      e instanceof EmailError
        ? e.message
        : "Une erreur est survenue lors de l'achat.";
    redirect(
      `/emails?site=${encodeURIComponent(site)}&error=${encodeURIComponent(msg)}`,
    );
  }
}

/**
 * Annule une adresse e-mail et rembourse (tant qu'aucun message n'est arrivé).
 * Renvoie un résultat au client (pas de redirection) pour afficher le message.
 */
export async function cancelEmailAction(
  id: string,
): Promise<{ ok: boolean; message?: string }> {
  const user = await requireUser();
  if (!id) return { ok: false, message: "Adresse introuvable." };
  return cancelEmailActivation(user.id, id);
}
