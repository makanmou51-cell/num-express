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

/**
 * Une ligne achetable. Les lignes arrivent DÉJÀ CLASSÉES, meilleure d'abord
 * (voir `choisirServeur` dans otp-catalog.ts) — la doc est formelle :
 * « /servers is authoritative ».
 */
export interface OtpServer {
  operator: string;
  server: string;
  server_name: string;
  price: number; // VND — votre prix, remise déduite, quand la clé est envoyée
  /**
   * Stock annoncé, une ESTIMATION. Toujours `1` sur vip3 et vip4, dont les
   * fournisseurs ne publient pas de stock : la doc dit explicitement de ne
   * PAS filtrer ces lignes sur `qty`.
   */
  qty: number;
  /**
   * Taux publié par le fournisseur en amont — **à ne pas utiliser**.
   *
   * Piège coûteux : `0` signifie « NON PUBLIÉ », pas « aucun code ne passe ».
   * Filtrer dessus écarte des serveurs parfaitement bons — c'est le travers du
   * `deliverability` de 1001SMS, une valeur par défaut prise pour une mesure.
   * Ses valeurs oscillent en plus du simple au double dans l'heure : relevé le
   * 2027-01-01 sur canada/whatsapp, virtual8 est passé de 65,85 % à 36,17 % et
   * virtual66 de 47,96 % à 68,97 % en soixante minutes. Toujours `null` sur les
   * paliers VIP. La doc tranche : « Prefer ve_rate ».
   */
  rate: number | null;
  /**
   * LA mesure qui compte : la part des commandes d'AccKit elles-mêmes, sur ce
   * couple pays + service et sur sept jours glissants, qui ont reçu un code.
   * Calculée sur ce serveur précis dès six commandes terminées, sinon sur tous
   * les serveurs du même palier. Mise à 0 dès que les trois premières
   * échouent. `null` = pas encore assez de données — le cas de 24 lignes sur
   * 28 relevées le 2027-01-01.
   */
  ve_rate: number | null;
  /** Nombre de commandes terminées derrière `ve_rate`. Quand `ve_rate` est
   *  null, c'est le total du couple tous serveurs confondus — du contexte, pas
   *  le compte de cette ligne. */
  ve_mau: number | null;
  /** Serveur NOUVEAU, épinglé en tête tant qu'il n'a pas de statistiques.
   *  Donc non éprouvé : la doc conseille de lui préférer une ligne classée. */
  ghim: boolean;
  tier: string; // "normal" | "vip1" | "vip2" | "vip3" | "vip4"
  hold: number; // minutes — celui de la commande fait foi
}

/* ── Les délais, et un conflit qu'on ne peut pas résoudre ────────────────
   La doc demande 120 s sur /buy (« can take up to about 90 s » : certains
   paliers enchaînent plusieurs appels en amont avant de connaître le numéro)
   et 60 s sur /check, /cancel et les lectures.

   Impossible ici : les fonctions Vercel de ce projet sont plafonnées à 60 s
   (maxDuration). Un délai client de 120 s serait donc une fiction — la
   fonction mourrait avant, et sans laisser de trace exploitable. On se place
   juste SOUS le plafond, pour que ce soit notre code qui constate l'échec et
   le journalise, plutôt que l'hebergeur qui coupe.

   Le risque que ça laisse, et pourquoi il est tenable : si AccKit depasse
   55 s sur /buy, la location a pu etre creee et facturee, et aucune route ne
   liste les commandes pour la retrouver. Mais l'argent revient tout seul —
   AccKit rembourse integralement toute location sans code 30 s apres son
   echeance, soit un quart d'heure au pire. Et le CLIENT n'est jamais debite :
   num express ne preleve qu'apres un achat confirme. La perte est donc
   temporaire, pour num express seul, et se recupere sans intervention.

   La vraie parade reste celle de la doc : NE JAMAIS rejouer un /buy apres un
   delai depasse. */
const TIMEOUT_BUY_MS = 55_000;
const TIMEOUT_SUIVI_MS = 55_000;
const TIMEOUT_LECTURE_MS = 45_000;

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
      TIMEOUT_LECTURE_MS,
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
      TIMEOUT_LECTURE_MS,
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
      TIMEOUT_BUY_MS,
    );
    if (!j.order?.id) {
      throw new AccKitError("NO_ORDER", "AccKit n'a pas créé la location.");
    }
    /* Numéro illisible — rare, mais documenté. La location est facturée et
       inutilisable : on la rend tout de suite plutôt que d'attendre le
       remboursement automatique dans un quart d'heure. */
    if (!j.order.phone) {
      await this.cancel(j.order.id).catch(() => null);
      throw new AccKitError(
        "NO_PHONE",
        "AccKit n'a pas pu lire le numéro — location annulée et remboursée.",
      );
    }
    return j.order;
  },

  /** État d'une location : `code` et `text` se remplissent à l'arrivée du SMS. */
  async check(id: number | string): Promise<OtpOrder | null> {
    try {
      const j = await accGet<{ order?: OtpOrder }>(
        `/otp/check?id=${encodeURIComponent(String(id))}`,
        TIMEOUT_SUIVI_MS,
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
      const j = await accPost<{ order?: OtpOrder }>(
        "/otp/cancel",
        { id: String(id) },
        TIMEOUT_SUIVI_MS,
      );
      return j.order ?? null;
    } catch (e) {
      if (e instanceof AccKitError && e.code === "API") return null;
      throw e;
    }
  },
};
