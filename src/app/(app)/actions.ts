"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import {
  cancelActivation,
  requestNewCode,
  purchaseNumber,
  PurchaseError,
} from "@/lib/activations";
import {
  confirmTopup,
  startTopup,
  getPaymentProvider,
  reconcilePendingTopups,
} from "@/lib/payments";
import { env } from "@/lib/env";
import { prisma } from "@/lib/db";
import { isGrizzlyMock } from "@/lib/grizzly/client";
import { sendVerificationEmail } from "@/lib/auth/tokens";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  purchaseSchema,
  topupSchema,
  changePasswordSchema,
  updateNameSchema,
} from "@/lib/validation";
import type { ActionState } from "@/lib/forms";

// Détecte l'exception interne lancée par redirect() pour la relancer.
function isRedirectError(e: unknown): boolean {
  return (
    typeof e === "object" &&
    e !== null &&
    "digest" in e &&
    typeof (e as { digest?: unknown }).digest === "string" &&
    (e as { digest: string }).digest.startsWith("NEXT_REDIRECT")
  );
}

export async function purchaseAction(formData: FormData): Promise<void> {
  const user = await requireUser();

  if (!(await checkRateLimit("purchase", user.id))) {
    redirect(`/buy?error=${encodeURIComponent("Trop de requêtes. Réessayez dans un instant.")}`);
  }

  // Garde optionnelle : e-mail vérifié requis pour acheter.
  if (env.requireEmailVerification && !user.emailVerifiedAt) {
    redirect(
      `/dashboard?error=${encodeURIComponent("Vérifiez votre e-mail avant d'acheter.")}`,
    );
  }

  const parsed = purchaseSchema.safeParse({
    service: formData.get("service"),
    country: formData.get("country"),
  });
  if (!parsed.success) {
    redirect(`/buy?error=${encodeURIComponent("Sélection invalide.")}`);
  }
  /* Le client a peut-etre paye sans que le webhook soit arrive : il aurait
     alors un solde insuffisant alors que son argent est bien parti. On le
     reconcilie AVANT de verifier son solde — c est le moment ou il revient
     sur le site, donc le plus tot ou l on peut agir pour lui.
     Mesure en production : un depot de 900 F a mis 63 minutes a etre credite,
     parce que rien ne le verifiait entre le webhook perdu et le retour du
     client sur la page portefeuille. */
  try {
    await reconcilePendingTopups(user.id);
  } catch {
    /* Prestataire indisponible : on continue. Si le solde suffit deja,
       l achat doit aboutir malgre tout. */
  }

  const { service, country } = parsed.data;
  const verifyType =
    String(formData.get("verify") ?? "SMS").toUpperCase() === "CALL"
      ? "CALL"
      : "SMS";

  try {
    const activation = await purchaseNumber(
      user.id,
      service,
      country,
      verifyType,
    );
    redirect(`/numbers/${activation.id}`);
  } catch (e) {
    if (isRedirectError(e)) throw e;
    const msg =
      e instanceof PurchaseError
        ? e.message
        : "Une erreur est survenue lors de l'achat.";
    redirect(`/buy/${service}?error=${encodeURIComponent(msg)}`);
  }
}

export async function topupAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  if (!(await checkRateLimit("topup", user.id))) {
    return { error: "Trop de tentatives de recharge. Réessayez dans un instant." };
  }
  const parsed = topupSchema.safeParse({ amount: formData.get("amount") });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Montant invalide." };
  }

  const phone = String(formData.get("phone") ?? "").trim() || undefined;
  // Moyen de paiement choisi par le client (BKApay, LeekPay…). Validé plus bas
  // par startTopup contre la liste des prestataires réellement proposés.
  const provider = String(formData.get("provider") ?? "").trim() || undefined;

  let url: string;
  try {
    url = (await startTopup(user, parsed.data.amount, phone, provider))
      .paymentUrl;
  } catch (e) {
    return {
      error: `Impossible d'initier le paiement : ${(e as Error).message}`,
    };
  }
  redirect(url);
}

export async function cancelActivationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "");
  const res = await cancelActivation(user.id, id);
  revalidatePath(`/numbers/${id}`);
  revalidatePath("/numbers");
  return res.ok
    ? { success: "Numéro annulé et remboursé." }
    : { error: res.message };
}

export async function requestNewCodeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "");
  if (!(await checkRateLimit("purchase", user.id))) {
    return { error: "Trop de demandes. Patientez un instant." };
  }
  const res = await requestNewCode(user.id, id);
  revalidatePath(`/numbers/${id}`);
  return res.ok
    ? { success: "Nouveau code demandé. Le SMS devrait arriver sous peu." }
    : { error: res.message };
}

/** DÉMO uniquement : simule la réception du SMS (comme si le numéro venait
 * d'être utilisé sur le service). Passe l'activation à RECEIVED. */
export async function deliverDemoCodeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  if (!isGrizzlyMock) {
    return { error: "Disponible uniquement en mode démo." };
  }
  const id = String(formData.get("id") ?? "");
  const activation = await prisma.activation.findFirst({
    where: { id, userId: user.id },
  });
  if (!activation || activation.status !== "WAITING_CODE") {
    return { error: "Activation non éligible." };
  }
  const code = String(100000 + Math.floor(Math.random() * 900000));
  await prisma.activation.update({
    where: { id },
    data: { status: "RECEIVED", smsCode: code },
  });
  revalidatePath(`/numbers/${id}`);
  return { success: "Code SMS reçu (démo)." };
}

/** Modifie le nom affiché (espace compte). */
export async function updateNameAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  const parsed = updateNameSchema.safeParse({ name: formData.get("name") });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Nom invalide" };
  }
  if (parsed.data.name === (user.name ?? "")) {
    return { success: "Nom inchangé." };
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { name: parsed.data.name },
  });
  // Le nom s'affiche sur l'espace compte ET sur la page Plus (carte profil).
  revalidatePath("/compte");
  revalidatePath("/plus");
  return { success: "Nom mis à jour." };
}

/**
 * Change le mot de passe d'un client CONNECTÉ (il connaît l'ancien).
 *
 * Différent de la réinitialisation par e-mail (reset) : ici pas de jeton, c'est
 * l'ancien mot de passe qui prouve la possession. On incrémente `tokenVersion`
 * pour DÉCONNECTER tous les autres appareils (un téléphone perdu, un partage de
 * mot de passe qu'on révoque), puis on recrée la session courante avec la
 * nouvelle version pour que l'auteur du changement, lui, reste connecté.
 */
export async function changePasswordAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  // Anti-force brute sur l'ancien mot de passe (clé par compte).
  if (!(await checkRateLimit("auth", user.id))) {
    return { error: "Trop de tentatives. Réessayez dans quelques minutes." };
  }
  const parsed = changePasswordSchema.safeParse({
    currentPassword: formData.get("currentPassword"),
    newPassword: formData.get("newPassword"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Données invalides" };
  }
  const { currentPassword, newPassword } = parsed.data;

  const row = await prisma.user.findUnique({
    where: { id: user.id },
    select: { passwordHash: true },
  });
  if (!row) {
    return { error: "Compte introuvable." };
  }
  if (!(await verifyPassword(currentPassword, row.passwordHash))) {
    return { error: "Mot de passe actuel incorrect." };
  }
  if (await verifyPassword(newPassword, row.passwordHash)) {
    return { error: "Le nouveau mot de passe doit être différent de l'ancien." };
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash: await hashPassword(newPassword),
      tokenVersion: { increment: 1 },
    },
    select: { tokenVersion: true },
  });
  await createSession(user.id, updated.tokenVersion);
  return {
    success:
      "Mot de passe modifié. Vos autres appareils ont été déconnectés par sécurité.",
  };
}

export async function resendVerificationAction(
  _prev: ActionState,
  _formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  if (user.emailVerifiedAt) {
    return { success: "Votre e-mail est déjà vérifié." };
  }
  try {
    await sendVerificationEmail({ id: user.id, email: user.email });
  } catch {
    return { error: "Envoi impossible pour le moment. Réessayez." };
  }
  return { success: "E-mail de vérification renvoyé." };
}

/** DEV uniquement : simule la confirmation d'une recharge (provider manuel). */
export async function simulateTopupAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  // Jamais exploitable en production (défense en profondeur).
  if (process.env.NODE_ENV === "production") {
    return { error: "Indisponible." };
  }
  if (getPaymentProvider().name !== "manual") {
    return { error: "Simulation indisponible : un prestataire réel est actif." };
  }
  const txId = String(formData.get("tx") ?? "");
  // Scope par utilisateur : on ne confirme que SA propre transaction (anti-IDOR).
  const res = await confirmTopup(`manual-${txId}`, true, {
    expectedUserId: user.id,
  });
  revalidatePath("/wallet");
  return res.status === "credited" || res.status === "already"
    ? { success: "Recharge confirmée (simulation)." }
    : { error: "Confirmation impossible." };
}
