import "server-only";
import { env } from "@/lib/env";

/**
 * Client AccKit — API revendeur (comptes & biens numériques) :
 *   base https://acckit.com/api/v1, clé `api_key` sur CHAQUE appel,
 *   en-tête `Accept: application/json` OBLIGATOIRE — sans lui, les erreurs de
 *   validation arrivent en redirection HTML 302 au lieu d'un JSON 422.
 *   Devise : VND. Échec métier = HTTP 200 {"status": false, "msg": "..."}.
 *
 * Règle d'or de la doc (§7) : /buy n'a PAS de clé d'idempotence. En cas de
 * timeout, d'erreur réseau ou de 5xx sur /buy, on NE RENVOIE JAMAIS la
 * requête — la commande a pu être créée. On réconcilie via /orders.
 */

export class AccKitError extends Error {
  code: string;
  /**
   * Drapeaux structurés que /otp/buy joint à TOUS ses échecs (sauf la clé
   * invalide). La documentation est explicite : « Branch on fields, never on
   * msg ». On les remonte donc sur l'erreur, pour que l'appelant décide sur
   * des champs plutôt que sur un texte susceptible de changer.
   */
  /** La ligne ne peut pas livrer maintenant : en reprendre une AUTRE. */
  soldOut?: boolean;
  /** Solde insuffisant. Avec `thieu` à 0, erreur passagère au débit. */
  needDeposit?: boolean;
  /** VND manquants = prix de la commande moins le solde actuel. */
  thieu?: number;
  constructor(
    code: string,
    message: string,
    drapeaux?: { soldOut?: boolean; needDeposit?: boolean; thieu?: number },
  ) {
    super(message);
    this.name = "AccKitError";
    this.code = code;
    if (drapeaux) {
      this.soldOut = drapeaux.soldOut;
      this.needDeposit = drapeaux.needDeposit;
      this.thieu = drapeaux.thieu;
    }
  }
}

function apiKey(): string {
  const key = env.acckit.apiKey;
  if (!key) {
    throw new AccKitError(
      "NO_KEY",
      "ACCKIT_API_KEY manquante. Renseigne ta clé AccKit dans les variables d'environnement.",
    );
  }
  return key;
}

/**
 * Codes HTTP à traiter AVANT de lire le corps.
 *
 * Deux d'entre eux étaient de vrais pièges, decouverts dans la documentation
 * officielle (version 2026-09-30) :
 *
 * - **429.** AccKit plafonne à 240 requêtes par minute et par clé, TOUS
 *   appels confondus. Le corps est alors {"message": "Too Many Attempts."} —
 *   donc un JSON valide, sans `status: false`. Sans ce garde-fou, il
 *   traversait `parseJson` et `checkBusinessError` sans broncher, et
 *   l'appelant recevait un objet dont `data` est `undefined` : une liste
 *   VIDE au lieu d'une erreur. C'est exactement le catalogue amputé en
 *   silence que ce projet s'est déjà pris avec 1001SMS. Un 429 est par
 *   ailleurs rejeté AVANT que quoi que ce soit ne se passe : il est donc le
 *   seul échec que l'on puisse rejouer sans risque, /buy compris.
 *
 * - **404.** Quand la boutique coupe le module OTP, tout répond 404 sauf
 *   /balance. Ce n'est pas une erreur de chemin, c'est un fournisseur
 *   indisponible — il faut basculer, pas afficher une page blanche.
 */
function verifierStatut(http: number, retryAfter: string | null): void {
  if (http === 429) {
    const s = Number(retryAfter);
    throw new AccKitError(
      "RATE_LIMIT",
      `AccKit limite le débit (240 req/min). Réessayer dans ${Number.isFinite(s) && s > 0 ? s : 10} s.`,
    );
  }
  // 5xx = état inconnu côté fournisseur (comme un timeout) : jamais de retry.
  if (http >= 500) throw new AccKitError("HTTP_5XX", `AccKit HTTP ${http}`);
  if (http === 404) {
    throw new AccKitError(
      "UNAVAILABLE",
      "Service AccKit indisponible (404) — module coupé côté boutique.",
    );
  }
  if (http === 405) {
    throw new AccKitError("INVALID", "Mauvaise méthode HTTP sur AccKit (405).");
  }
  if (http === 422) {
    throw new AccKitError("INVALID", "Paramètres refusés par AccKit (422).");
  }
}

async function parseJson(text: string): Promise<unknown> {
  try {
    return JSON.parse(text);
  } catch {
    throw new AccKitError(
      "PARSE",
      `Réponse AccKit illisible : ${text.slice(0, 120)}`,
    );
  }
}

/** Les échecs métier arrivent en HTTP 200 avec status:false — on les détecte. */
function checkBusinessError(json: unknown): void {
  const j = json as {
    status?: boolean;
    msg?: string;
    sold_out?: boolean;
    need_deposit?: boolean;
    thieu?: number;
  };
  if (j && j.status === false) {
    throw new AccKitError("API", j.msg || "AccKit a refusé la requête.", {
      soldOut: j.sold_out === true,
      needDeposit: j.need_deposit === true,
      thieu: Number.isFinite(j.thieu) ? Number(j.thieu) : undefined,
    });
  }
}

export async function accPost<T>(
  path: string,
  fields: Record<string, string | number>,
  timeoutMs = 30_000,
): Promise<T> {
  const body = new URLSearchParams({ api_key: apiKey() });
  for (const [k, v] of Object.entries(fields)) body.set(k, String(v));

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${env.acckit.baseUrl}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body,
      cache: "no-store",
      signal: ctrl.signal,
    });
  } catch (e) {
    throw new AccKitError(
      (e as Error).name === "AbortError" ? "TIMEOUT" : "NETWORK",
      (e as Error).name === "AbortError"
        ? "AccKit n'a pas répondu à temps."
        : `Erreur réseau vers AccKit : ${(e as Error).message}`,
    );
  } finally {
    clearTimeout(timer);
  }

  verifierStatut(res.status, res.headers.get("retry-after"));
  const json = await parseJson((await res.text()).trim());
  checkBusinessError(json);
  return json as T;
}

export async function accGet<T>(path: string, timeoutMs = 30_000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    const sep = path.includes("?") ? "&" : "?";
    res = await fetch(
      `${env.acckit.baseUrl}${path}${sep}api_key=${encodeURIComponent(apiKey())}`,
      { headers: { Accept: "application/json" }, cache: "no-store", signal: ctrl.signal },
    );
  } catch (e) {
    throw new AccKitError(
      (e as Error).name === "AbortError" ? "TIMEOUT" : "NETWORK",
      (e as Error).name === "AbortError"
        ? "AccKit n'a pas répondu à temps."
        : `Erreur réseau vers AccKit : ${(e as Error).message}`,
    );
  } finally {
    clearTimeout(timer);
  }
  verifierStatut(res.status, res.headers.get("retry-after"));
  const json = await parseJson((await res.text()).trim());
  checkBusinessError(json);
  return json as T;
}

export interface AccProduct {
  id_product: number;
  name: string;
  desc: string | null;
  price: number; // prix catalogue, VND (peut être "10000.0")
  quantity: number; // stock
}

export interface AccCategory {
  id: number;
  name: string;
  icon: string | null;
  list_product: AccProduct[];
}

export interface AccOrderLine {
  uid: string;
  full_info: string;
  link_backup?: string;
}

export interface AccOrder {
  id: number;
  quantity: number;
  price: number;
  total_price: number;
  type: string; // nom du produit
  created_at: string;
  data: AccOrderLine[];
  id_product: number;
}

export interface AccOrderSummary {
  id: number;
  quantity: number;
  price: number;
  total_price: number;
  type: string;
  created_at: string;
  id_product: number;
}

export const acckit = {
  /** Catalogue complet : catégories visibles avec leurs produits en vente. */
  async categories(): Promise<AccCategory[]> {
    const j = await accGet<{ data?: AccCategory[] }>("/categories");
    return j.data ?? [];
  },

  /** Solde du compte AccKit (VND). */
  async balance(): Promise<number> {
    const j = await accPost<{ balance?: number }>("/balance", {});
    return Number(j.balance) || 0;
  },

  /**
   * Achète `quantity` unités d'un produit. Peut répondre « pending » (débité,
   * livraison plus tard). TIMEOUT/NETWORK/HTTP_5XX = état INCONNU : ne jamais
   * renvoyer, réconcilier via findRecentOrder.
   *
   * Timeout 50 s : au-delà, la fonction Vercel (60 s) mourrait avant qu'on ait
   * enregistré la trace CHECK — c'est elle qui rend la réconciliation possible.
   */
  async buy(
    idProduct: number,
    quantity: number,
  ): Promise<{ orderId: number; pending: boolean; accounts: string[] }> {
    const j = await accPost<{
      order_id?: number;
      pending?: boolean;
      data?: { full_info?: string }[];
    }>("/buy", { id_product: idProduct, quantity }, 50_000);
    if (!j.order_id) {
      throw new AccKitError("NO_ORDER", "AccKit n'a pas créé la commande.");
    }
    return {
      orderId: j.order_id,
      pending: j.pending === true,
      accounts: (j.data ?? [])
        .map((l) => l.full_info ?? "")
        .filter((s) => s.length > 0),
    };
  },

  /** Une commande avec ses comptes livrés (et le prix réellement facturé). */
  async order(orderId: number): Promise<AccOrder> {
    const j = await accPost<AccOrder & { status?: boolean }>("/order", {
      order_id: orderId,
    });
    return j;
  },

  /** Historique des commandes, 10 par page, plus récentes d'abord. */
  async orders(page = 1): Promise<AccOrderSummary[]> {
    const j = await accPost<{ data?: AccOrderSummary[] }>("/orders", { page });
    return j.data ?? [];
  },

  /**
   * Réconciliation après un /buy incertain : retrouve une commande créée vers
   * `since` pour ce produit (marge de 2 min avant, horloges jamais synchros).
   */
  async findRecentOrder(
    idProduct: number,
    since: Date,
  ): Promise<AccOrderSummary | null> {
    const floor = since.getTime() - 2 * 60_000;
    for (const page of [1, 2]) {
      const list = await this.orders(page);
      for (const o of list) {
        if (
          o.id_product === idProduct &&
          new Date(o.created_at).getTime() >= floor
        ) {
          return o;
        }
      }
      if (list.length < 10) break; // plus de page suivante
    }
    return null;
  },
};
