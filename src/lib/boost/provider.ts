import "server-only";
import { env } from "@/lib/env";

/**
 * Client UNIQUE des panels SMM (« Boost réseaux sociaux »).
 *
 * ── Pourquoi un seul client pour deux fournisseurs ──────────────────────
 * AccKit et Peakerr parlent exactement le même protocole, dit « Perfect
 * Panel » : un POST en x-www-form-urlencoded avec `key` + `action`, et les
 * mêmes noms de champs (`service`, `link`, `quantity`, `order`). Vérifié en
 * direct le 2026-12-29 contre https://acckit.com/api/v1/smm : `action=balance`
 * y renvoie le même `{"balance":"…","currency":"…"}` que Peakerr, et
 * `action=services` le même tableau `{service,name,type,category,rate,min,max,
 * refill,cancel}`. Dupliquer le client aurait donc dupliqué les bugs.
 *
 * ── Les deux différences qui comptent ───────────────────────────────────
 * 1. LA DEVISE. Peakerr facture en USD, AccKit en VND (dong). Le champ `rate`
 *    ne veut PAS DU TOUT dire la même chose d'un panel à l'autre : 500 chez
 *    Peakerr = 310 000 F CFA, 500 chez AccKit = 12 F CFA. Toute comparaison
 *    de prix passe donc par `rateToXof`, jamais par `rate` brut.
 *
 * 2. LE REFILL. AccKit n'a PAS d'action `refill`. Interrogée, son API répond
 *    textuellement : « Action non valide. Disponibles : services, add, status,
 *    cancel, balance. » La recharge des abonnés perdus ne peut se faire QUE à
 *    la main sur acckit.com/buff-like/history. D'où `canRefill: false` : le
 *    catalogue ne doit jamais promettre au client une recharge automatique
 *    qu'on serait incapable de déclencher.
 *    En échange, AccKit sait ANNULER une commande (`cancel`) — ce que Peakerr
 *    ne sait pas faire. C'est un vrai gain : une commande qui n'avance pas
 *    peut être annulée et remboursée par le fournisseur, au lieu d'être
 *    remboursée à nos frais au bout de cinq jours.
 */

export type BoostProviderKey = "acckit" | "peakerr";

export class BoostProviderError extends Error {
  code: string;
  provider: BoostProviderKey;
  constructor(provider: BoostProviderKey, code: string, message: string) {
    super(message);
    this.name = "BoostProviderError";
    this.code = code;
    this.provider = provider;
  }
}

interface ProviderConfig {
  key: BoostProviderKey;
  /** Nom affiché à l'admin. */
  label: string;
  url: string;
  apiKey: string;
  /** Nom de la variable d'environnement, pour un message d'erreur utile. */
  apiKeyVar: string;
  /** Devise dans laquelle le panel facture (et renvoie son solde). */
  currency: string;
  /** Convertit un tarif fournisseur « par 1000 » en F CFA. */
  rateToXof(rate: number): number;
  /** Le panel sait-il recharger (refill) par API ? */
  canRefill: boolean;
  /** Le panel sait-il annuler une commande par API ? */
  canCancel: boolean;
  /** Où recharger son solde, pour l'alerte admin. */
  topupHint: string;
}

function configFor(key: BoostProviderKey): ProviderConfig {
  if (key === "peakerr") {
    return {
      key: "peakerr",
      label: "Peakerr",
      url: env.peakerr.baseUrl,
      apiKey: env.peakerr.apiKey,
      apiKeyVar: "PEAKERR_API_KEY",
      currency: "USD",
      // Peakerr facture en dollars : 1 $ ≈ FX_TO_XOF francs.
      rateToXof: (rate) => rate * env.pricing.fxToXof,
      canRefill: true,
      canCancel: false,
      topupHint: "Recharge en crypto sur peakerr.com quand ça baisse.",
    };
  }
  return {
    key: "acckit",
    label: "AccKit",
    url: env.acckit.smmUrl,
    apiKey: env.acckit.apiKey,
    apiKeyVar: "ACCKIT_API_KEY",
    currency: "VND",
    // AccKit facture en dong : ACCKIT_VND_PER_XOF dong pour 1 F CFA.
    rateToXof: (rate) => rate / env.acckit.vndPerXof,
    canRefill: false,
    canCancel: true,
    topupHint: "Recharge ton solde sur acckit.com quand ça baisse.",
  };
}

/** Le fournisseur Boost ACTIF (variable BOOST_PROVIDER). */
export function activeBoostProvider(): BoostProviderKey {
  return env.boostProvider === "peakerr" ? "peakerr" : "acckit";
}

/** Config d'un fournisseur (par défaut : l'actif). */
export function boostProviderInfo(key?: BoostProviderKey): ProviderConfig {
  return configFor(key ?? activeBoostProvider());
}

/**
 * Le fournisseur d'une commande DÉJÀ PASSÉE.
 *
 * Les commandes antérieures à la bascule portent `provider = "peakerr"`. Les
 * interroger chez AccKit renverrait « commande inexistante » — et comme une
 * commande qui n'avance jamais finit par être remboursée au bout de cinq
 * jours, on rembourserait de notre poche des commandes que Peakerr est en
 * train de livrer normalement.
 *
 * D'où le repli sur « peakerr » et non sur le fournisseur actif : une valeur
 * absente ne peut venir que d'une ligne antérieure à la migration, donc d'une
 * commande partie chez Peakerr. Se tromper dans ce sens-là coûte un statut non
 * rafraîchi ; se tromper dans l'autre coûte un remboursement indu.
 */
export function providerOf(stored: string | null | undefined): BoostProviderKey {
  return stored === "acckit" ? "acckit" : "peakerr";
}

async function call<T>(
  provider: BoostProviderKey,
  params: Record<string, string | number>,
  timeoutMs = 20_000,
): Promise<T> {
  const cfg = configFor(provider);
  if (!cfg.apiKey) {
    throw new BoostProviderError(
      provider,
      "NO_KEY",
      `${cfg.apiKeyVar} manquante. Renseigne ta clé ${cfg.label} dans les variables d'environnement.`,
    );
  }

  const body = new URLSearchParams({ key: cfg.apiKey });
  for (const [k, v] of Object.entries(params)) body.set(k, String(v));

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  let text: string;
  try {
    res = await fetch(cfg.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        // AccKit renvoie une redirection HTML au lieu d'un JSON sans cet
        // en-tête ; Peakerr l'ignore. Inoffensif pour l'un, vital pour l'autre.
        Accept: "application/json",
      },
      body,
      cache: "no-store",
      signal: ctrl.signal,
    });
    text = (await res.text()).trim();
  } catch (e) {
    throw new BoostProviderError(
      provider,
      (e as Error).name === "AbortError" ? "TIMEOUT" : "NETWORK",
      (e as Error).name === "AbortError"
        ? `${cfg.label} n'a pas répondu à temps.`
        : `Erreur réseau vers ${cfg.label} : ${(e as Error).message}`,
    );
  } finally {
    clearTimeout(timer);
  }

  // 5xx = état INCONNU côté fournisseur. La commande a pu partir quand même :
  // on remonte un code distinct pour que l'appelant ne renvoie JAMAIS la
  // requête (aucun des deux panels n'a de clé d'idempotence sur `add`).
  if (res.status >= 500) {
    throw new BoostProviderError(
      provider,
      "HTTP_5XX",
      `${cfg.label} a répondu HTTP ${res.status}.`,
    );
  }

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new BoostProviderError(
      provider,
      "PARSE",
      `Réponse ${cfg.label} illisible : ${text.slice(0, 120)}`,
    );
  }

  /* Les deux panels signalent un échec métier différemment :
       Peakerr -> HTTP 200 + {"error":"…"}
       AccKit  -> HTTP 4xx + {"status":false,"error":"…","message":"… (vn)"}
     On accepte les deux formes. `error` est en anglais chez AccKit et
     `message` en vietnamien : on garde `error`, lisible dans les logs. */
  const j = json as { error?: unknown; status?: unknown; message?: unknown };
  const failed = Boolean(j?.error) || j?.status === false || !res.ok;
  if (failed) {
    const reason =
      (typeof j?.error === "string" && j.error) ||
      (typeof j?.message === "string" && j.message) ||
      `${cfg.label} a refusé la requête (HTTP ${res.status}).`;
    throw new BoostProviderError(provider, "API", String(reason));
  }
  return json as T;
}

export interface SmmService {
  service: number;
  name: string;
  type: string;
  category: string;
  /** Tarif pour 1000 unités, DANS LA DEVISE DU PANEL (USD ou VND). */
  rate: string | number;
  min: string | number;
  max: string | number;
  refill?: boolean;
  cancel?: boolean;
}

export interface SmmStatus {
  status: string;
  startCount: number;
  remains: number;
  charge: number;
}

export const smm = {
  /** Solde du panel, dans SA devise, plus sa conversion en F CFA. */
  async balance(
    provider?: BoostProviderKey,
  ): Promise<{ balance: number; currency: string; balanceXof: number }> {
    const key = provider ?? activeBoostProvider();
    const cfg = configFor(key);
    const j = await call<{ balance?: string | number; currency?: string }>(
      key,
      { action: "balance" },
    );
    const balance = Number(j.balance) || 0;
    return {
      balance,
      currency: j.currency || cfg.currency,
      // Le solde est exprimé dans la même unité que les tarifs : la même
      // conversion s'applique (ce n'est pas « par 1000 » ici, juste la devise).
      balanceXof: Math.round(cfg.rateToXof(balance)),
    };
  },

  /** Catalogue complet du panel. */
  async services(provider?: BoostProviderKey): Promise<SmmService[]> {
    const list = await call<SmmService[]>(
      provider ?? activeBoostProvider(),
      { action: "services" },
      60_000, // 5 700 services chez AccKit : la réponse est volumineuse.
    );
    return Array.isArray(list) ? list : [];
  },

  /**
   * Passe une commande. NE JAMAIS RENVOYER après TIMEOUT / NETWORK / HTTP_5XX :
   * aucun des deux panels n'accepte de clé d'idempotence, un second envoi
   * créerait une deuxième commande payante.
   */
  async addOrder(
    provider: BoostProviderKey,
    service: number,
    link: string,
    quantity: number,
  ): Promise<{ orderId: string }> {
    const j = await call<{
      order?: number | string;
      order_id?: number | string;
      id?: number | string;
    }>(provider, { action: "add", service, link, quantity }, 45_000);
    // Peakerr renvoie `order`. AccKit renvoie `order` lui aussi sur son API
    // SMM, mais `order_id` sur son API revendeur : on accepte les deux plutôt
    // que de perdre l'identifiant d'une commande déjà payée.
    const raw = j.order ?? j.order_id ?? j.id;
    if (raw === undefined || raw === null || raw === "" || Number(raw) === 0) {
      throw new BoostProviderError(
        provider,
        "NO_ORDER",
        `${configFor(provider).label} n'a pas créé la commande.`,
      );
    }
    return { orderId: String(raw) };
  },

  /** État d'une commande chez le panel qui l'a reçue. */
  async status(
    provider: BoostProviderKey,
    orderId: string,
  ): Promise<SmmStatus> {
    const j = await call<{
      status?: string;
      start_count?: string | number;
      startCount?: string | number;
      remains?: string | number;
      charge?: string | number;
    }>(provider, { action: "status", order: orderId });
    return {
      status: j.status ?? "Unknown",
      startCount: Number(j.start_count ?? j.startCount) || 0,
      remains: Number(j.remains) || 0,
      charge: Number(j.charge) || 0,
    };
  },

  /** Recharge les unités perdues. Indisponible chez AccKit (voir en-tête). */
  async refill(
    provider: BoostProviderKey,
    orderId: string,
  ): Promise<{ refillId: string }> {
    const cfg = configFor(provider);
    if (!cfg.canRefill) {
      throw new BoostProviderError(
        provider,
        "NO_REFILL_API",
        `${cfg.label} ne sait pas recharger par API. Il faut cliquer « Refill » à la main sur acckit.com/buff-like/history.`,
      );
    }
    const j = await call<{ refill?: string | number }>(provider, {
      action: "refill",
      order: orderId,
    });
    if (j.refill === undefined || j.refill === null || Number(j.refill) === 0) {
      throw new BoostProviderError(
        provider,
        "NO_REFILL",
        "Refill indisponible pour cette commande.",
      );
    }
    return { refillId: String(j.refill) };
  },

  /**
   * Annule une commande (et la fait rembourser par le panel). AccKit seulement.
   *
   * ATTENTION au nom du parametre : AccKit attend `order` au SINGULIER, pas
   * `orders` comme le veut la spec Perfect Panel. Avec `orders`, AccKit
   * ignore le champ et repond « Incorrect order ID » pour TOUTE commande, y
   * compris une commande bien vivante — l'erreur ment sur sa cause et donne
   * l'impression que l'identifiant est faux. Verifie en direct le 2026-12-29 :
   *   orders=357 -> 404 « Incorrect order ID »
   *   order=357  -> 400 « Service does not support cancel »  (la vraie reponse)
   *
   * Tous les services ne sont pas annulables : ceux marques « Garantie :
   * Aucune » renvoient « Service does not support cancel ». L'appelant doit
   * donc traiter l'echec comme normal et rembourser le client de sa poche.
   */
  async cancel(provider: BoostProviderKey, orderId: string): Promise<void> {
    const cfg = configFor(provider);
    if (!cfg.canCancel) {
      throw new BoostProviderError(
        provider,
        "NO_CANCEL_API",
        `${cfg.label} ne sait pas annuler une commande par API.`,
      );
    }
    await call(provider, { action: "cancel", order: orderId });
  },
};

/** Normalise le statut d'un panel vers nos états internes. */
export function normalizeStatus(s: string): string {
  const t = s.trim().toLowerCase();
  if (t === "completed") return "COMPLETED";
  if (t === "partial") return "PARTIAL";
  if (t === "canceled" || t === "cancelled") return "CANCELED";
  if (t === "refunded") return "REFUNDED";
  if (t === "in progress") return "IN_PROGRESS";
  if (t === "processing") return "PROCESSING";
  // « Verifying » et « Canceling » sont propres à AccKit : la commande est
  // vivante, on la garde en cours plutôt que de la croire terminée.
  if (t === "pending" || t === "verifying") return "PENDING";
  if (t === "fail" || t === "failed" || t === "error") return "FAILED";
  return "PROCESSING";
}
