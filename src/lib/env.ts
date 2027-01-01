// Accès centralisé et typé aux variables d'environnement.
// On ne jette pas au chargement du module pour ne pas casser le build ;
// chaque service vérifie ce dont il a besoin au moment de l'appel.

function str(key: string, fallback?: string): string {
  // .trim() : évite qu'un espace/retour-ligne parasite (copié-collé, pipe CLI)
  // ne casse une URL ou une clé.
  const v = process.env[key]?.trim();
  if (v === undefined || v === "") {
    return fallback ?? "";
  }
  return v;
}

function num(key: string, fallback: number): number {
  const v = process.env[key];
  if (v === undefined || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function bool(key: string, fallback = false): boolean {
  const v = process.env[key];
  if (v === undefined || v === "") return fallback;
  return ["1", "true", "yes", "on"].includes(v.toLowerCase());
}

function list(key: string): string[] {
  return str(key)
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export const env = {
  // ── Application ──
  appUrl: str("APP_URL", "http://localhost:3000"),
  authSecret: str("AUTH_SECRET"),
  // E-mails promus automatiquement administrateurs (à la connexion/inscription).
  adminEmails: list("ADMIN_EMAILS"),
  // Exiger la vérification de l'e-mail avant d'acheter.
  requireEmailVerification: bool("REQUIRE_EMAIL_VERIFICATION", false),
  // Secret protégeant les routes cron.
  cronSecret: str("CRON_SECRET"),
  // Durée de validité d'une activation (min). 0 = auto selon le fournisseur :
  // elle DOIT coller à celle du fournisseur, sinon le client attend un numéro
  // déjà libéré. OnlineSim = 15 min, AccKit = 15 min (hold), Grizzly = 20 min.
  activationTtlMin: num("ACTIVATION_TTL_MIN", 0),

  // ── Connexion Google (OAuth 2.0) ──
  // Active le bouton « Continuer avec Google » quand les deux clés sont
  // présentes (Google Cloud Console → Identifiants → ID client OAuth « Web »).
  google: {
    clientId: str("GOOGLE_CLIENT_ID"),
    clientSecret: str("GOOGLE_CLIENT_SECRET"),
  },

  // ── Grizzly SMS ──
  grizzly: {
    apiKey: str("GRIZZLY_API_KEY"),
    baseUrl: str("GRIZZLY_BASE_URL", "https://api.grizzlysms.com/stubs/handler_api.php"),
    // Devise dans laquelle Grizzly facture le compte (pour la conversion en F CFA).
    currency: str("GRIZZLY_CURRENCY", "USD"),
    // Force le mode démo (données simulées) même si une clé est présente.
    mock: bool("GRIZZLY_MOCK", false),
  },

  // Fournisseur de numéros actif :
  //   grizzly | onlinesim | herosms | acckit | sms1001
  // Bascule à chaud (variable d'env) pour comparer sans réécrire de code.
  smsProvider: str("SMS_PROVIDER", "grizzly").toLowerCase(),

  // Fournisseur de SECOURS, pris automatiquement quand le principal est
  // INJOIGNABLE (panne réseau, domaine mort, 5xx) — pas quand il répond
  // « plus de stock », qui est une réponse et pas une panne.
  //
  // Pourquoi il existe : du 29 décembre 21 h 15 au 1er janvier, hero-sms.com
  // est passé en NXDOMAIN — le domaine a cessé d'exister, confirmé par le
  // résolveur local ET par 8.8.8.8. Résultat : deux jours sans une seule
  // vente de numéro, et deux clients repartis sans code le 31. Un fournisseur
  // unique est un point de panne unique.
  //
  // « acckit » par défaut, mais sans effet tant qu'ACCKIT_API_KEY est absente.
  // Mettre « none » pour désactiver le secours.
  smsFallbackProvider: str("SMS_FALLBACK_PROVIDER", "acckit").toLowerCase(),

  // ── 1001SMS (API REST revendeur) ──
  // Seul fournisseur branché à ce jour qui POUSSE le code par webhook signé
  // au lieu d'obliger à l'interroger en boucle. Facture en USD, comme Grizzly
  // et HeroSMS : le taux `pricing.fxToXof` s'applique tel quel.
  sms1001: {
    apiKey: str("SMS1001_API_KEY"),
    baseUrl: str("SMS1001_BASE_URL", "https://www.1001sms.com/api/v1"),
    // Secret de signature du webhook. 1001SMS ne le donne QU'UNE FOIS, au
    // premier enregistrement de l'URL (PUT /webhooks/config). Sans lui le
    // webhook est refusé : on ne crédite pas un code sur parole.
    webhookSecret: str("SMS1001_WEBHOOK_SECRET"),
    // Dépassement de prix toléré (F CFA) entre le tarif annoncé et le tarif
    // RÉELLEMENT facturé. Mesuré le 29 octobre : deux achats identiques à une
    // minute d'écart, 0,31 $ puis 2,11 $ — leur API n'accepte aucun plafond,
    // le contrôle ne peut donc être qu'a posteriori (voir buyFromSms1001).
    // 1 200 F laisse au moins 1 300 F de marge sur un bénéfice visé de 2 500.
    maxDepassementXof: num("SMS1001_MAX_DEPASSEMENT_XOF", 1200),
  },

  // ── OnlineSim (fournisseur alternatif, en évaluation) ──
  onlinesim: {
    apiKey: str("ONLINESIM_API_KEY"),
  },

  // ── HeroSMS (protocole sms-activate, identique à Grizzly) ──
  // Fournisseur premium : numéros non-VoIP frais → délivre bien WhatsApp.
  // Quand SMS_PROVIDER=herosms, le client Grizzly cible cet endpoint (même
  // protocole `handler_api.php`) ; seul le catalogue diffère (getPrices, sans
  // paliers fournisseur).
  heroSms: {
    apiKey: str("HEROSMS_API_KEY"),
    baseUrl: str("HEROSMS_BASE_URL", "https://hero-sms.com/stubs/handler_api.php"),
    // API REST moderne (OpenAPI 3.2). MÊME clé que l'ancienne, mais en-tête
    // `Authorization: ApiKey <clé>` (pas Bearer). C'est la seule API qui expose
    // les adresses e-mail jetables (section `Emails`), absentes du handler_api.
    restBaseUrl: str("HEROSMS_REST_BASE_URL", "https://hero-sms.com/api/v1"),
    // Devise de facturation du compte HeroSMS (pour la conversion en F CFA).
    currency: str("HEROSMS_CURRENCY", "USD"),
  },

  // ── Tarification : bénéfice fixe par tranche de coût ──
  pricing: {
    // Taux de conversion devise fournisseur -> F CFA (coût converti).
    fxToXof: num("FX_TO_XOF", 620),
    // Tranche 1 : coût < tier1MaxXof -> +tier1ProfitXof.
    tier1MaxXof: num("TIER1_MAX_XOF", 1000),
    tier1ProfitXof: num("TIER1_PROFIT_XOF", 2500),
    // Tranche 2 : tier1MaxXof <= coût <= tier2MaxXof -> +tier2ProfitXof.
    tier2MaxXof: num("TIER2_MAX_XOF", 7000),
    tier2ProfitXof: num("TIER2_PROFIT_XOF", 2500),
    // Tranche 3 : coût > tier2MaxXof -> +tier3ProfitXof.
    tier3ProfitXof: num("TIER3_PROFIT_XOF", 2500),
    // Arrondi du prix public au multiple supérieur (F CFA).
    roundToXof: num("PRICE_ROUND_XOF", 5),
    // Prix public minimum (F CFA).
    minPriceXof: num("MIN_PRICE_XOF", 300),
    // Micro-variation déterministe par pays (F CFA) : évite que des pays au
    // coût de gros identique affichent exactement le même prix. 0 = désactivé.
    jitterMaxXof: num("PRICE_JITTER_XOF", 300),
    // Palier de prix visé chez Grizzly (getPricesV3) : 0 = le moins cher,
    // 1 = le plus cher. Les fournisseurs premium délivrent le code beaucoup
    // plus vite ; le client étant facturé sur le palier choisi, la marge est
    // préservée. 1 par défaut = fiabilité maximale.
    tierLevel: num("PRICE_TIER_LEVEL", 1),
    // Petite tolérance au-dessus du palier visé (dérive de prix entre
    // l'affichage et l'achat). Le palier fait déjà plafond : 5 % suffit.
    maxPriceBuffer: num("MAX_PRICE_BUFFER", 0.05),
    // Stock minimum pour qu'un pays soit proposé (fiabilité). Réglé pour
    // Grizzly, qui annonce d'énormes stocks (getPricesV3).
    minStockCount: num("MIN_STOCK_COUNT", 500),
    // Seuil DÉDIÉ à OnlineSim : il rapporte de PETITS stocks réels (5-100 par
    // pays). Le seuil Grizzly (500) cacherait presque tous les pays, dont
    // l'Espagne. 1 = on propose tout pays qui a au moins un numéro dispo.
    onlineSimMinStock: num("ONLINESIM_MIN_STOCK", 1),
    // Seuil DÉDIÉ à HeroSMS (getPrices renvoie un stock réel par pays). Frais
    // et abondant : 1 = on propose tout pays ayant au moins un numéro dispo.
    heroSmsMinStock: num("HEROSMS_MIN_STOCK", 1),
    // Seuil de numéros PHYSIQUES (non-VoIP) à partir duquel un pays est marqué
    // « Fiable » (le code arrive quasi à coup sûr). En dessous : proposé quand
    // même mais sans badge. L'API HeroSMS ne permettant pas de forcer le
    // premium, le stock physique est le SEUL vrai signal de fiabilité.
    heroSmsReliablePhysical: num("HEROSMS_RELIABLE_PHYSICAL", 500),
    // Bénéfice fixe (F CFA) par numéro LOUÉ (location), quelle que soit la durée
    // (1 à 30 jours). Marge dédiée, distincte des activations.
    heroSmsRentProfitXof: num("HEROSMS_RENT_PROFIT_XOF", 5000),
    // Bénéfice fixe (F CFA) par ADRESSE E-MAIL JETABLE (activation e-mail
    // HeroSMS). Le coût amont est minuscule ($0.01–0.045) : le prix public est
    // donc ~marge + quelques francs. Marge dédiée, distincte des SMS.
    emailProfitXof: num("EMAIL_PROFIT_XOF", 1500),
    // Stock minimum pour qu'un FOURNISSEUR soit ciblable. Bas (20) car sur
    // WhatsApp les fournisseurs FIABLES sont les chers, à petit stock (20-37) —
    // les gros lots bon marché ne délivrent pas. On les rend donc ciblables.
    minProviderStock: num("MIN_PROVIDER_STOCK", 20),
  },

  // ── Boost réseaux sociaux (panel SMM) ──
  // Fournisseur ACTIF du Boost : « acckit » ou « peakerr ». Les deux parlent le
  // même protocole (Perfect Panel : key + action), voir src/lib/boost/provider.ts.
  // Changer cette variable suffit à basculer : chaque palier du catalogue porte
  // l'ID de service des DEUX fournisseurs. Les commandes déjà passées, elles,
  // restent interrogées chez le fournisseur qui les a reçues (colonne
  // `BoostOrder.provider`) — sinon on demanderait à AccKit des nouvelles d'une
  // commande Peakerr, et on rembourserait des commandes parfaitement vivantes.
  boostProvider: str("BOOST_PROVIDER", "acckit").toLowerCase(),

  peakerr: {
    apiKey: str("PEAKERR_API_KEY"),
    baseUrl: str("PEAKERR_BASE_URL", "https://peakerr.com/api/v2"),
  },

  // ── Comptes de réseaux sociaux + Boost (revendeur AccKit) ──
  acckit: {
    apiKey: str("ACCKIT_API_KEY"),
    baseUrl: str("ACCKIT_BASE_URL", "https://acckit.com/api/v1"),
    // Endpoint BOOST (SMM), distinct de l'API revendeur « comptes ». Même clé,
    // et surtout MÊME QUOTA (60 requêtes/min par IP) : le Boost et les Comptes
    // puisent dans le même seau.
    smmUrl: str("ACCKIT_SMM_URL", "https://acckit.com/api/v1/smm"),
    // Combien de VND (dong) pour 1 F CFA : AccKit facture en VND.
    vndPerXof: num("ACCKIT_VND_PER_XOF", 42),
    // Bénéfice fixe par compte vendu (F CFA), ajouté au coût converti.
    profitXof: num("ACCKIT_PROFIT_XOF", 3000),
  },

  // ── Numéros à l’abonnement (Telnyx) ──
  // Piste en cours d’évaluation : un numéro américain coûte ~1 USD/mois et
  // 0,004 USD par SMS reçu, là où un numéro HeroSMS loué au mois reviendrait à
  // une vingtaine de milliers de francs. Rien n’est vendu tant que la réception
  // des codes n’est pas prouvée.
  telnyx: {
    apiKey: str("TELNYX_API_KEY"),
    baseUrl: str("TELNYX_BASE_URL", "https://api.telnyx.com/v2"),
    /* Clé PUBLIQUE de signature des webhooks (Ed25519, base64). Ce n’est PAS
       un secret : elle est conçue pour être publiée, et Telnyx la sert en
       clair sur `GET /v2/public_key`. Elle est donc inscrite ici comme valeur
       par défaut — sans quoi un oubli de variable d’environnement ferait
       rejeter TOUS les webhooks en silence. Reste surchargeable au cas où
       Telnyx la ferait tourner. */
    publicKey: str(
      "TELNYX_PUBLIC_KEY",
      "Snfq+QfijM+orel7HFVSfUGFDqWQsaKpE/phH1CxNDo=",
    ),
  },

  // ── Affiliation ──
  affiliate: {
    // Part de chaque achat d'un filleul reversée au parrain (0..1).
    commissionRate: num("AFFILIATE_COMMISSION_RATE", 0.1),
    // Bonus de bienvenue versé au FILLEUL à sa 1re recharge (0 = désactivé).
    // Petit par défaut : la marge est ~4 000 F/vente, un bonus trop gros la mange.
    welcomeBonusXof: num("AFFILIATE_WELCOME_BONUS_XOF", 250),
    // Cumul minimum de recharges CRÉDITÉES avant de verser le bonus filleul.
    // Doit rester > welcomeBonusXof pour qu'un faux compte ne soit jamais
    // rentable : il faut verser plus d'argent réel que le bonus pour l'obtenir
    // (garde-fou anti multi-comptes / Sybil). 0 = verser dès la 1re recharge.
    welcomeBonusMinTopupXof: num("AFFILIATE_WELCOME_BONUS_MIN_TOPUP_XOF", 1000),
  },

  // ── E-mail ──
  mail: {
    provider: str("MAIL_PROVIDER", "log"), // log | resend
    from: str("MAIL_FROM", "num express <no-reply@num-express.local>"),
    // Adresse RÉELLE de réponse/désabonnement (améliore la délivrabilité).
    replyTo: str("MAIL_REPLY_TO"),
    resendApiKey: str("RESEND_API_KEY"),
  },

  // ── Paiement ──
  payment: {
    provider: str("PAYMENT_PROVIDER", "manual"), // bkapay | leekpay | fedapay | moneyfusion | manual
    // Prestataires PROPOSÉS au client au moment de recharger (il choisit).
    // Liste ordonnée, séparée par des virgules : le premier est le défaut.
    // Vide -> on se rabat sur `provider` seul. Ex : "bkapay,leekpay".
    providers: list("PAYMENT_PROVIDERS"),
    bkapay: {
      // Clé privée payin (sk_payin_live_…) : crée les sessions côté serveur.
      secretKey: str("BKAPAY_SECRET_KEY"),
      // Clé publique (pk_live_…) : redirection côté navigateur. Non requise ici.
      publicKey: str("BKAPAY_PUBLIC_KEY"),
      // Secret de signature payin (cs_…, HMAC-SHA256) pour vérifier le webhook.
      webhookSecret: str("BKAPAY_WEBHOOK_SECRET"),
      baseUrl: str("BKAPAY_BASE_URL", "https://bkapay.com"),
      currency: str("BKAPAY_CURRENCY", "XOF"),
    },
    moneyfusion: {
      // URL de l'API de paiement du marchand (tableau de bord MoneyFusion).
      apiUrl: str("MONEYFUSION_API_URL"),
      // Base de vérification du statut par token.
      statusUrl: str(
        "MONEYFUSION_STATUS_URL",
        "https://www.pay.moneyfusion.net/paiementNotif",
      ),
    },
    leekpay: {
      secretKey: str("LEEKPAY_SECRET_KEY"),
      publicKey: str("LEEKPAY_PUBLIC_KEY"),
      // Secret DÉDIÉ pour vérifier la signature du webhook (jamais la clé publique).
      webhookSecret: str("LEEKPAY_WEBHOOK_SECRET"),
      baseUrl: str("LEEKPAY_BASE_URL", "https://leekpay.fr"),
      currency: str("LEEKPAY_CURRENCY", "XOF"),
    },
    fedapay: {
      secretKey: str("FEDAPAY_SECRET_KEY"),
      environment: str("FEDAPAY_ENVIRONMENT", "sandbox"), // sandbox | live
      webhookSecret: str("FEDAPAY_WEBHOOK_SECRET"),
      currency: str("FEDAPAY_CURRENCY", "XOF"),
    },
    saspay: {
      // Clé secrète (sk_live_… / sk_test_), portée Encaissement (PAYIN).
      secretKey: str("SASPAY_SECRET_KEY"),
      baseUrl: str("SASPAY_BASE_URL", "https://api.saspay.me/api/v1"),
      // Secret de signature webhook (HMAC-SHA256 sur `${timestamp}.${corps}`).
      // Facultatif : le crédit passe de toute façon par la réconciliation.
      webhookSecret: str("SASPAY_WEBHOOK_SECRET"),
      currency: str("SASPAY_CURRENCY", "XOF"),
      country: str("SASPAY_COUNTRY", "BJ"),
    },
  },
};

export function requireGrizzlyKey(): string {
  if (!env.grizzly.apiKey) {
    throw new Error(
      "GRIZZLY_API_KEY manquant. Renseigne ta clé API Grizzly dans .env",
    );
  }
  return env.grizzly.apiKey;
}
