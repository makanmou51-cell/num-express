import "server-only";
import { env } from "@/lib/env";

/**
 * Client de l'API REST moderne de HeroSMS — `https://hero-sms.com/api/v1`.
 *
 * C'est une SECONDE API, distincte de l'ancienne `stubs/handler_api.php`
 * (protocole sms-activate) utilisée par `@/lib/grizzly/client`. Elle seule
 * expose les ADRESSES E-MAIL JETABLES (tag `Emails` de la spec OpenAPI 3.2).
 *
 * Authentification : en-tête `Authorization: ApiKey <clé>` — PAS Bearer. La
 * clé est la MÊME que celle du handler_api (`HEROSMS_API_KEY`) ; vérifié en
 * live le 2026-12-25 (`GET /emails/domains` → 200).
 *
 * Réponses : succès = JSON `{ data, meta? }`. Erreurs = JSON
 * `{ title, details, errors? }` (title = code type `Unauthenticated.`,
 * `NO_BALANCE`, `OFFER_NOT_FOUND`, `CANCEL_DENIED_MESSAGE_RECEIVED`…).
 */

export class HeroRestError extends Error {
  /** Code court (le `title` renvoyé par HeroSMS, ou un code réseau/interne). */
  code: string;
  /** Statut HTTP (0 = pas de réponse). */
  status: number;
  constructor(code: string, message: string, status = 0) {
    super(message);
    this.name = "HeroRestError";
    this.code = code;
    this.status = status;
  }
}

/** Un domaine e-mail disponible pour un site, avec son prix de gros et son stock. */
export interface HeroEmailDomain {
  /** Nom de domaine (ex. `gmx.fr`). */
  name: string;
  /** Prix d'UN mail dans la devise du compte (USD). */
  cost: number;
  /** Nombre de mails disponibles à ce prix. */
  count: number;
}

/** Vue d'une activation e-mail renvoyée par l'API (`EmailActivation`). */
export interface HeroEmailActivation {
  id: number | string;
  site?: string;
  /** L'adresse e-mail jetable générée. */
  email?: string | null;
  /** WAIT (en attente) | SUCCESS (message reçu) | CANCEL (annulée/remboursée). */
  status: string;
  /** Le code extrait du message (peut être null même si un message est arrivé). */
  value?: string | null;
  /** La lettre complète reçue. */
  message?: string | null;
  /** Coût réel (devise du compte, USD). */
  cost?: number;
  currency?: number;
  date?: string;
}

function auth(): { baseUrl: string; apiKey: string } {
  return { baseUrl: env.heroSms.restBaseUrl, apiKey: env.heroSms.apiKey };
}

/** Normalise une erreur JSON `{title, details, errors}` de HeroSMS. */
function errorFromBody(body: unknown, status: number): HeroRestError {
  if (body && typeof body === "object") {
    const b = body as {
      title?: string;
      details?: string;
      errors?: Record<string, string[]>;
    };
    const title = b.title ?? `HTTP_${status}`;
    // Les erreurs de validation (422) détaillent le champ fautif.
    const firstFieldErr = b.errors
      ? Object.values(b.errors).flat().find(Boolean)
      : undefined;
    const msg = firstFieldErr ?? b.details ?? title;
    return new HeroRestError(title, msg, status);
  }
  return new HeroRestError(`HTTP_${status}`, `Erreur HeroSMS (${status}).`, status);
}

async function call<T>(
  method: "GET" | "POST" | "DELETE",
  path: string,
  opts: {
    query?: Record<string, string | number | undefined>;
    body?: Record<string, unknown>;
  } = {},
): Promise<T> {
  const { baseUrl, apiKey } = auth();
  if (!apiKey) {
    throw new HeroRestError("NO_KEY", "Clé API HeroSMS absente.", 0);
  }

  const url = new URL(baseUrl + path);
  for (const [k, v] of Object.entries(opts.query ?? {})) {
    if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      cache: "no-store",
      headers: {
        Authorization: `ApiKey ${apiKey}`,
        Accept: "application/json",
        ...(opts.body ? { "Content-Type": "application/json" } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    throw new HeroRestError(
      "NETWORK",
      `Erreur réseau vers HeroSMS : ${(e as Error).message}`,
      0,
    );
  }

  // 204 No Content (annulation réussie) : rien à parser.
  if (res.status === 204) return undefined as T;

  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      throw new HeroRestError(
        "BAD_JSON",
        `Réponse HeroSMS illisible (HTTP ${res.status}).`,
        res.status,
      );
    }
  }

  if (!res.ok) throw errorFromBody(json, res.status);
  return json as T;
}

export const heroRest = {
  /**
   * Domaines e-mail disponibles pour un site, triés par prix croissant.
   * `site` = le site OÙ le client va saisir l'adresse (ex. `telegram.com`).
   */
  async emailDomains(site: string): Promise<HeroEmailDomain[]> {
    const j = await call<{ data?: HeroEmailDomain[] }>(
      "GET",
      "/emails/domains",
      { query: { site } },
    );
    const list = Array.isArray(j?.data) ? j.data : [];
    return list
      .filter((d) => d && d.name && d.cost >= 0 && d.count > 0)
      .sort((a, b) => a.cost - b.cost || b.count - a.count);
  },

  /**
   * Achète une activation e-mail : génère une adresse jetable pour recevoir le
   * mail de vérification du `site`, via le `domain` choisi. `maxPrice` plafonne
   * le coût (devise du compte).
   */
  async buyEmail(opts: {
    site: string;
    domain: string;
    maxPrice?: number;
  }): Promise<HeroEmailActivation> {
    const j = await call<{ data?: HeroEmailActivation }>("POST", "/emails", {
      body: {
        site: opts.site,
        domain: opts.domain,
        ...(opts.maxPrice !== undefined ? { maxPrice: opts.maxPrice } : {}),
      },
    });
    if (!j?.data?.id) {
      throw new HeroRestError("BAD_RESPONSE", "Réponse d'achat e-mail illisible.");
    }
    return j.data;
  },

  /** État d'une activation e-mail (WAIT / SUCCESS / CANCEL) + code + message. */
  async getEmail(emailId: string | number): Promise<HeroEmailActivation> {
    const j = await call<{ data?: HeroEmailActivation }>(
      "GET",
      `/emails/${emailId}`,
    );
    if (!j?.data) {
      throw new HeroRestError("NOT_FOUND", "Activation e-mail introuvable.", 404);
    }
    return j.data;
  },

  /** Annule une activation e-mail (remboursement fournisseur si éligible). */
  async cancelEmail(emailId: string | number): Promise<void> {
    await call<void>("DELETE", `/emails/${emailId}`);
  },
};
