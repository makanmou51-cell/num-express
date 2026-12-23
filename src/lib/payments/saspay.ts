import "server-only";
import crypto from "node:crypto";
import { env } from "@/lib/env";
import type {
  ChargeStatus,
  CreateChargeInput,
  CreateChargeResult,
  PaymentProvider,
  WebhookResult,
} from "@/lib/payments/types";

/**
 * SasPay — agrégateur de paiement africain (Mobile Money + carte), 18 pays.
 *
 * Flux num express = CHECKOUT HÉBERGÉ (comme LeekPay) :
 *   POST /checkout-sessions/   -> { id, checkout_url } ; on redirige le client
 *   vers checkout_url (il choisit MTN/Moov/Celtiis et confirme sur la page SasPay).
 *
 * Crédit par RÉCONCILIATION (au retour sur /wallet + cron), jamais sur la seule
 * foi d'un payload : GET /checkout-sessions/{id}/ -> status PAID. (SasPay signe
 * bien ses webhooks, MAIS leur payload ne contient pas l'id de session -> on ne
 * peut pas relier un webhook à NOTRE recharge. num express réconcilie déjà
 * nativement par polling, donc on s'appuie dessus : pas besoin de webhook.)
 *
 * Auth : en-tête `Authorization: Bearer sk_…`. Montants en unités majeures,
 * décimal ("1000.00" = 1000 XOF). Doc : https://docs.saspay.me
 */

const APPROVED = new Set(["PAID", "SUCCESS"]);
const FAILED = new Set(["EXPIRED", "CANCELLED", "CANCELED", "FAILED"]);

/**
 * Panne TRANSITOIRE de SasPay (500/429/timeout/réseau), par opposition à une
 * erreur définitive. Le webhook doit répondre 5xx dans ce cas (rejeu), un 400
 * lui ferait abandonner la livraison.
 */
export class SaspayUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SaspayUnavailableError";
  }
}

function apiBase(): string {
  return env.payment.saspay.baseUrl.replace(/\/+$/, "");
}

function authHeader(): string {
  const key = env.payment.saspay.secretKey;
  if (!key) throw new Error("SASPAY_SECRET_KEY manquant.");
  return `Bearer ${key}`;
}

async function saspayFetch(
  url: string,
  opts: RequestInit,
  timeoutMs = 25000,
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal, cache: "no-store" });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") {
      throw new SaspayUnavailableError(
        "SasPay met trop de temps à répondre. Réessayez.",
      );
    }
    throw new SaspayUnavailableError(
      `SasPay injoignable: ${(e as Error)?.message ?? "erreur réseau"}`,
    );
  } finally {
    clearTimeout(timer);
  }
}

/** Statut autoritatif d'une session de checkout (source de vérité : l'API). */
async function fetchStatus(sessionId: string): Promise<ChargeStatus> {
  const res = await saspayFetch(
    `${apiBase()}/checkout-sessions/${encodeURIComponent(sessionId)}/`,
    { headers: { Authorization: authHeader(), Accept: "application/json" } },
  );
  if (!res.ok) {
    throw new SaspayUnavailableError(`SasPay statut a échoué: ${res.status}`);
  }
  const json = await res.json();
  const data = json?.data ?? json;
  const status = String(data?.status ?? "").trim().toUpperCase();
  // On crédite le montant DEMANDÉ (ce que le client voulait recharger), pas le
  // net après frais : sur num express le client doit recevoir son plein montant
  // (les frais de paiement sont absorbés par le commerçant, ou payés par le
  // client si fee_charge_mode=ADD_ON). confirmTopup plafonne au demandé.
  const amountRaw = data?.amount ?? data?.requested_amount;
  const amountNum = Number(amountRaw);
  return {
    approved: APPROVED.has(status) || Boolean(data?.paid_at),
    failed: FAILED.has(status),
    amountXof: Number.isFinite(amountNum) && amountNum > 0 ? amountNum : undefined,
  };
}

export const saspayProvider: PaymentProvider = {
  name: "saspay",

  async createCharge(input: CreateChargeInput): Promise<CreateChargeResult> {
    const nom = (input.customer.name ?? "").trim() || input.customer.email;
    const res = await saspayFetch(`${apiBase()}/checkout-sessions/`, {
      method: "POST",
      headers: {
        Authorization: authHeader(),
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        amount: input.amountXof.toFixed(2), // décimal, unités majeures (XOF)
        currency: env.payment.saspay.currency,
        country: env.payment.saspay.country,
        customer_email: input.customer.email,
        customer_name: nom,
        customer_phone: input.customer.phone ?? undefined,
        description: input.description,
        return_url: input.callbackUrl, // retour après paiement réussi
        // Frais payés par le client si le compte autorise l'override, sinon
        // ignoré silencieusement (le réglage par défaut du compte s'applique).
        fee_charge_mode: "ADD_ON",
        // Notre référence (id de transaction locale), au cas où.
        metadata: { reference: input.reference },
      }),
    });

    if (!res.ok) {
      if (res.status >= 500) {
        throw new Error(
          "SasPay est momentanément indisponible. Réessayez dans un instant.",
        );
      }
      const body = await res.text();
      throw new Error(`SasPay checkout a échoué: ${res.status} ${body.slice(0, 200)}`);
    }

    const json = await res.json();
    const data = json?.data ?? json;
    const providerRef = String(data?.id ?? "");
    const paymentUrl = data?.checkout_url;
    if (!providerRef || !paymentUrl) {
      throw new Error("SasPay: réponse inattendue (id / checkout_url manquant).");
    }
    return { providerRef, paymentUrl: String(paymentUrl) };
  },

  async parseWebhook(
    rawBody: string,
    headers: Headers,
  ): Promise<WebhookResult | null> {
    // Vérif de signature si un secret est configuré : HMAC-SHA256 hex de
    // `${timestamp}.${corps brut}` ; en-tête X-Webhook-Signature ; horodatage
    // X-Webhook-Timestamp (rejet si l'écart dépasse 5 min — anti-rejeu).
    const secret = env.payment.saspay.webhookSecret;
    if (secret) {
      const sig = (headers.get("x-webhook-signature") ?? "").trim();
      const ts = (headers.get("x-webhook-timestamp") ?? "").trim();
      const tsNum = Number(ts);
      if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 300) {
        throw new Error("Webhook SasPay : horodatage invalide ou périmé.");
      }
      const expected = crypto
        .createHmac("sha256", secret)
        .update(`${ts}.${rawBody}`)
        .digest("hex");
      const ok =
        sig.length === expected.length &&
        crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
      if (!ok) throw new Error("Signature webhook SasPay invalide.");
    }
    // Le payload webhook ne porte pas l'id de la session de checkout : on ne
    // peut pas le relier à notre recharge. Le crédit passe par la
    // réconciliation (fetchChargeStatus au retour + cron). On accuse réception.
    return null;
  },

  fetchChargeStatus(providerRef: string): Promise<ChargeStatus> {
    return fetchStatus(providerRef);
  },
};
