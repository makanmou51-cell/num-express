import "server-only";
import { accGet, accPost, AccKitError } from "./client";

/**
 * Client OTP AccKit — location de numéros pour recevoir un code SMS.
 *
 * C'est une API DIFFÉRENTE de celle des comptes (`client.ts`) et de celle du
 * Boost (`/smm`), alors qu'elles partagent la même clé et le MÊME PORTEFEUILLE
 * en VND. Une location de numéro consomme donc le solde qui sert aussi au
 * Boost : surveiller l'un sans l'autre mène à un refus d'achat surprise.
 *
 * Cartographiée en direct le 2027-01-01 (aucune doc publique). Sept routes :
 *
 *   GET  /otp/countries                      193 pays
 *   GET  /otp/services?country=X             catalogue d'un pays (1 366 pour england)
 *   GET  /otp/servers?country=X&service=Y    LES LIGNES ACHETABLES  <- la clé
 *   POST /otp/buy      country, service, server|operator
 *   GET  /otp/check?id=N                     lit le code
 *   POST /otp/cancel   id                    rembourse
 *   GET  /otp/balance                        solde VND (partagé)
 *
 * `/otp/orders` N'EXISTE PAS (404) : impossible de réconcilier un achat
 * incertain en listant l'historique comme on le fait pour les comptes. Les
 * identifiants de location doivent donc être enregistrés en base par l'appelant
 * AVANT d'être perdus. C'est pour ça que `buy()` ci-dessous est la seule
 * fonction du fichier à ne jamais devoir être relancée après un timeout.
 *
 * Comme le reste d'AccKit : échec métier = HTTP 200 + {"status": false, "msg"}.
 * Les transports partagés s'en chargent et lèvent AccKitError("API").
 */

/** Un numéro loué, tel que le rendent /otp/buy, /otp/check et /otp/cancel. */
export interface OtpOrder {
  id: number;
  phone: string;
  /** WAITING | REFUNDED | … (un code reçu remplit `code`/`text`). */
  status: string;
  code: string | null;
  text: string | null;
  product: string; // slug service, ex. "whatsapp"
  country: string; // slug pays, ex. "england"
  operator: string | null;
  server: string | null;
  server_name: string | null;
  price: number; // VND réellement débités
  expires_at: string; // "17:30:37 01/01/2027" — heure locale AccKit (UTC+7)
  expires_ts: number; // horodatage UNIX en secondes — la seule valeur fiable
  vip: boolean;
  hold: number; // minutes de réservation
  expires_at_iso: string;
}

export interface OtpCountry {
  country: string; // slug, ex. "england"
  name: string;
  prefix: string;
  iso: string;
}

export interface OtpService {
  service: string; // slug, ex. "whatsapp"
  price_from: number; // VND, la ligne la moins chère
  qty: number;
  vip: boolean;
}

/** Une ligne achetable. `rate` est le taux de réussite MESURÉ par AccKit. */
export interface OtpServer {
  operator: string;
  server: string;
  server_name: string;
  price: number; // VND
  qty: number; // stock annoncé
  /** Taux de réussite en % — null quand AccKit n'a rien mesuré (cas des VIP). */
  rate: number | null;
  tier: string; // "vip2" | "normal" | …
  hold: number; // minutes
}

export const acckitOtp = {
  /** Solde VND — le MÊME portefeuille que le Boost et les comptes. */
  async balance(): Promise<number> {
    const j = await accGet<{ balance?: number }>("/otp/balance");
    return Number(j.balance) || 0;
  },

  async countries(): Promise<OtpCountry[]> {
    const j = await accGet<{ data?: OtpCountry[]; countries?: OtpCountry[] }>(
      "/otp/countries",
    );
    return j.data ?? j.countries ?? [];
  },

  /** Services vendus dans un pays, avec le prix plancher. */
  async services(country: string): Promise<OtpService[]> {
    const j = await accGet<{ data?: OtpService[]; services?: OtpService[] }>(
      `/otp/services?country=${encodeURIComponent(country)}`,
    );
    return j.data ?? j.services ?? [];
  },

  /**
   * Lignes achetables pour un couple (pays, service).
   *
   * Indispensable : /otp/buy REFUSE un achat sans `server` ou `operator`
   * (« Missing operator or server parameter »), et refuse une valeur inventée
   * (« This server is out of stock, please pick another. »). Le prix réel du
   * couple n'est connu QU'ICI — /otp/services ne donne qu'un plancher.
   */
  async servers(country: string, service: string): Promise<OtpServer[]> {
    const j = await accGet<{ data?: OtpServer[]; servers?: OtpServer[] }>(
      `/otp/servers?country=${encodeURIComponent(country)}&service=${encodeURIComponent(service)}`,
    );
    return j.data ?? j.servers ?? [];
  },

  /**
   * Loue un numéro. DÉBITE le portefeuille immédiatement.
   *
   * JAMAIS DE SECONDE TENTATIVE après TIMEOUT / NETWORK / HTTP_5XX : la
   * location a pu être créée, et comme `/otp/orders` n'existe pas, un doublon
   * serait invisible et facturé deux fois. L'appelant doit enregistrer l'`id`
   * retourné avant toute autre opération.
   *
   * 50 s de marge : la fonction Vercel meurt à 60 s.
   */
  async buy(
    country: string,
    service: string,
    server: string,
  ): Promise<OtpOrder> {
    const j = await accPost<{ order?: OtpOrder }>(
      "/otp/buy",
      { country, service, server },
      50_000,
    );
    if (!j.order?.id) {
      throw new AccKitError("NO_ORDER", "AccKit n'a pas créé la location.");
    }
    return j.order;
  },

  /** État d'une location : `code` et `text` se remplissent à l'arrivée du SMS. */
  async check(id: number | string): Promise<OtpOrder | null> {
    try {
      const j = await accGet<{ order?: OtpOrder }>(
        `/otp/check?id=${encodeURIComponent(String(id))}`,
      );
      return j.order ?? null;
    } catch (e) {
      // « Order not found » arrive en status:false : ce n'est pas une panne,
      // c'est une réponse. On la distingue des vraies erreurs réseau.
      if (e instanceof AccKitError && e.code === "API") return null;
      throw e;
    }
  },

  /**
   * Annule et REMBOURSE (vérifié : solde revenu au franc près). Rend la
   * location avec status « REFUNDED ».
   */
  async cancel(id: number | string): Promise<OtpOrder | null> {
    try {
      const j = await accPost<{ order?: OtpOrder }>("/otp/cancel", {
        id: String(id),
      });
      return j.order ?? null;
    } catch (e) {
      if (e instanceof AccKitError && e.code === "API") return null;
      throw e;
    }
  },
};
