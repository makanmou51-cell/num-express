import "server-only";
import { unstable_cache } from "next/cache";
import { env } from "@/lib/env";
import { computePublicPriceXof } from "@/lib/pricing";
import { getSettings, type AppSettings } from "@/lib/settings";
import {
  acckitOtp,
  type OtpServer,
  type OtpCountry,
  type OtpService,
} from "./otp-client";
import { AccKitError } from "./client";
// Cycle ESM assumé avec grizzly/catalog (qui nous importe pour ses branches
// fournisseur) : sans danger, serviceLabel n'est appelé qu'à l'exécution.
import type { CatalogOffer } from "@/lib/grizzly/catalog";
import { serviceLabel } from "@/lib/grizzly/catalog";

/** Vrai quand les numéros viennent de l'API OTP d'AccKit (SMS_PROVIDER=acckit). */
export const usingAcckitOtp = env.smsProvider === "acckit";

/** Codes service maison -> slug AccKit. Vérifiés un par un le 2027-01-01. */
export const ACCKIT_OTP_SERVICE: Record<string, string> = {
  wa: "whatsapp",
  tg: "telegram",
  ig: "instagram",
  fb: "facebook",
  go: "google",
  vi: "viber",
  tw: "twitter",
  ds: "discord",
  mm: "microsoft",
  am: "amazon",
  nf: "netflix",
  ub: "uber",
  lf: "tiktok",
  wb: "wechat",
  ot: "other",
  // `ya` (Yandex) et `vk` (VKontakte) n'ont PAS été trouvés dans les 1 366
  // services d'un pays témoin. Les slugs restent tentés : un pays peut les
  // vendre sans qu'ils soient au catalogue du pays témoin, et une absence
  // retire simplement le pays de la liste — jamais d'erreur visible.
  ya: "yandex",
  vk: "vkontakte",
};

/** Noms français. Les slugs AccKit ne sont pas ceux de 1001SMS : « england »
 *  et non « united-kingdom », « usa » et non « united-states ». */
const NOMS_FR: Record<string, string> = {
  england: "Royaume-Uni",
  usa: "États-Unis",
  canada: "Canada",
  portugal: "Portugal",
  spain: "Espagne",
  germany: "Allemagne",
  france: "France",
  netherlands: "Pays-Bas",
  belgium: "Belgique",
  italy: "Italie",
  greece: "Grèce",
  poland: "Pologne",
  austria: "Autriche",
  ireland: "Irlande",
  sweden: "Suède",
  finland: "Finlande",
  denmark: "Danemark",
  norway: "Norvège",
  switzerland: "Suisse",
  croatia: "Croatie",
  romania: "Roumanie",
  ukraine: "Ukraine",
  russia: "Russie",
  turkey: "Turquie",
  benin: "Bénin",
  togo: "Togo",
  "ivory-coast": "Côte d'Ivoire",
  "cote-divoire": "Côte d'Ivoire",
  senegal: "Sénégal",
  cameroon: "Cameroun",
  ghana: "Ghana",
  nigeria: "Nigéria",
  kenya: "Kenya",
  tanzania: "Tanzanie",
  uganda: "Ouganda",
  "south-africa": "Afrique du Sud",
  morocco: "Maroc",
  algeria: "Algérie",
  tunisia: "Tunisie",
  egypt: "Égypte",
  philippines: "Philippines",
  vietnam: "Viêt Nam",
  indonesia: "Indonésie",
  india: "Inde",
  thailand: "Thaïlande",
  malaysia: "Malaisie",
  bangladesh: "Bangladesh",
  pakistan: "Pakistan",
  brazil: "Brésil",
  mexico: "Mexique",
  colombia: "Colombie",
  argentina: "Argentine",
  peru: "Pérou",
  chile: "Chili",
};

/* ── Le choix de la ligne achetée ─────────────────────────────────────────

   AccKit range ses numéros en deux familles, et la différence décide de tout.
   Photo complète du 2027-01-01, WhatsApp sur les 193 pays, 214 lignes en
   stock :

       vip2    178 lignes   taux JAMAIS mesuré (rate: null)
       normal   36 lignes   taux mesuré — et le plus souvent mauvais :
                              31 lignes à 0,00 %
                               3 lignes sous 10 %
                               1 ligne  à 12,5 %
                               1 ligne  à 55,88 %

   `vip2` est le pool principal, et il est presque toujours le MOINS CHER :
   Royaume-Uni 13 923 VND contre 34 165 pour virtual34, Canada 12 156 contre
   18 453 pour virtual66. Les `virtual*` sont des fonds de stock, et ils sont
   VOLATILS : le 2027-01-01 au matin canada/whatsapp offrait quatre lignes, à
   midi une seule (vip2), et en fin d'après-midi cinq à nouveau. Leur taux
   bouge aussi — virtual66 relevé à 73,33 % puis 47,96 % dans la même journée.

   La règle a donc DEUX étages, et l'ordre compte.

   D'abord le taux, quand il est mesuré et bon. Relevé canadien de fin de
   journée :

       vip2        12 156 VND   289 F   taux inconnu
       virtual66   18 453 VND   439 F   47,96 %
       virtual12   18 636 VND   444 F   26,32 %
       virtual8    19 206 VND   457 F   65,85 %
       virtual34   52 253 VND  1244 F    8,00 %

   Prendre vip2 ferait économiser 168 F sur un numéro vendu 4 350 F. Ça n'a
   aucun sens : la marge de num express est FIXE, un numéro cher ne rapporte
   pas moins, et le vrai coût d'un échec n'est pas le prix du numéro mais un
   client qui n'a pas eu son code et qu'il faut rembourser. C'est exactement
   la facture de septembre — 678 ventes HeroSMS à 8 % de réussite. Entre 8 %
   et 65,85 %, la seule question raisonnable est le taux.

   Ensuite le prix, quand aucun taux ne renseigne. C'est le cas dans la
   quasi-totalité des pays : seules cinq lignes sur 214 affichaient un taux
   non nul. Là, on prend la moins chère — vip2 en pratique —, après avoir
   écarté ce qui est mesuré MAUVAIS. Un taux à 0 n'est pas une absence de
   mesure : AccKit rend `null` dans ce cas, et 0 veut dire zéro.

   Ce que la règle accepte sciemment : acheter un `vip2` dont personne ne
   connaît le taux, faute de mieux. C'est tenable parce qu'AccKit REMBOURSE
   intégralement une annulation — vérifié au franc près sur deux achats réels,
   123 915 VND avant, 111 759 après, 123 915 après annulation — et parce que
   num express rembourse déjà tout seul le client quand aucun code n'arrive.

   Le serveur retenu est enregistré sur chaque vente (colonne `operator`).
   C'est ce qui permettra de mesurer `vip2` sur NOS ventes — la mesure qui a
   manqué en septembre, et qui a coûté 678 ventes à 8 %. */

/** En dessous, une ligne MESURÉE est écartée : mieux vaut un taux inconnu
 *  qu'un taux connu pour mauvais. */
const PLANCHER_MESURE = 25;
/** Au-dessus, un taux mesuré l'emporte sur un prix plus bas. */
const SEUIL_CONFIANCE = 45;

export function choisirServeur(lignes: OtpServer[]): OtpServer | null {
  const dispo = lignes.filter((l) => l.qty > 0 && l.price > 0 && l.server);
  if (!dispo.length) return null;

  /* Étage 1 — une fiabilité prouvée. On prend le MEILLEUR taux, pas le moins
     cher parmi les bons : l'écart de prix entre deux lignes d'un même pays se
     compte en dizaines de francs, l'écart de réussite en dizaines de points. */
  const sures = dispo.filter(
    (l) => typeof l.rate === "number" && l.rate >= SEUIL_CONFIANCE,
  );
  if (sures.length) {
    return sures.reduce((a, b) => {
      const ra = a.rate ?? 0;
      const rb = b.rate ?? 0;
      if (rb !== ra) return rb > ra ? b : a;
      return b.price < a.price ? b : a;
    });
  }

  /* Étage 2 — rien de prouvé. On écarte le mesuré-mauvais et on prend le
     moins cher de ce qui reste (les lignes sans mesure, vip2 en tête). */
  const restantes = dispo.filter(
    (l) => typeof l.rate !== "number" || l.rate >= PLANCHER_MESURE,
  );
  if (!restantes.length) return null;
  return restantes.reduce((a, b) => {
    if (b.price !== a.price) return b.price < a.price ? b : a;
    return (b.rate ?? 0) > (a.rate ?? 0) ? b : a;
  });
}

/**
 * Règlages de prix convertis pour le VND.
 *
 * `computePublicPriceXof` fait `rawCost × fxToXof`, et `fxToXof` vaut 620 —
 * le dollar, devise de Grizzly et de 1001SMS. AccKit facture en DONG. On
 * substitue donc le taux du dong (1/42 F CFA par VND, réglable par
 * ACCKIT_VND_PER_XOF) plutôt que de convertir `rawCost` : le coût brut
 * enregistré sur chaque vente (`costRaw`) reste ainsi le prix VND réel, celui
 * qu'on peut recouper avec le relevé AccKit.
 */
function reglagesVnd(s: AppSettings): AppSettings {
  const vndPerXof = env.acckit.vndPerXof > 0 ? env.acckit.vndPerXof : 42;
  return { ...s, fxToXof: 1 / vndPerXof };
}

function nomPays(slug: string, nomApi?: string): string {
  return NOMS_FR[slug] ?? nomApi ?? slug;
}

function offreDepuisServeur(
  serviceCode: string,
  pays: OtpCountry,
  l: OtpServer,
  reglages: AppSettings,
): CatalogOffer {
  return {
    countryCode: pays.country,
    countryName: nomPays(pays.country, pays.name),
    iso: pays.iso ? pays.iso.toLowerCase() : null,
    // Le serveur DOIT être rejoué à l'achat : /otp/buy le refuse sans.
    providerId: l.server,
    serviceCode,
    serviceName: serviceLabel(serviceCode),
    rawCost: l.price, // VND
    count: l.qty,
    successRate: l.rate === null || l.rate === undefined ? undefined : l.rate,
    reliable: (l.rate ?? 0) >= 45,
    priceXof: computePublicPriceXof(
      l.price,
      reglages,
      `${serviceCode}:${pays.country}`,
    ),
  };
}

/* La liste des pays ne bouge pas : une journée de cache. */
const listePays = unstable_cache(() => acckitOtp.countries(), ["acckit:otp:countries"], {
  revalidate: 86_400,
});

/* ── UN SEUL balayage pour les quinze services ───────────────────────────

   AccKit n'expose AUCUNE route « pays qui vendent ce service » : /otp/servers
   exige un pays (422 sans), /otp/services aussi, et /otp/countries?service=X
   ignore le filtre et rend les 193 pays. Sondé le 2027-01-01 : /otp/prices,
   /otp/pricing et /otp/products n'existent pas (404). Il faut donc un appel
   par pays — la seule question est COMBIEN DE FOIS.

   La réponse tient dans un en-tête que l'API renvoie à chaque appel :

       x-ratelimit-limit: 240

   Deux cent quarante requêtes par fenêtre, tout compris. Sonder
   /otp/servers service par service en demanderait 193 × 15 = 2 895 : le seau
   serait vide au deuxième service, et le catalogue se viderait en silence —
   exactement le piège de 1001SMS (trente pays affichés sur quatre-vingt-six,
   sans la moindre erreur visible).

   /otp/services rend, LUI, tous les services d'un pays en UN appel — 1 366
   pour le Royaume-Uni. Un seul balayage de 193 appels suffit donc à servir
   les quinze services d'un coup, et il reste de la marge dans le seau
   (mesuré : 193 appels, 193 réponses, 81 jetons restants sur 240).

   Ce que le balayage ne donne pas, et pourquoi ce n'est pas grave.
   /otp/services ne rend qu'un prix plancher, pas le serveur ni son taux. Et
   ce plancher est parfois SOUS le prix du serveur réellement retenu — mesuré
   le 2027-01-01 : identique au Canada, au Portugal et en Allemagne, mais
   10 962 contre 13 923 au Royaume-Uni (−21 %) et 32 886 contre 44 200 aux
   États-Unis (−26 %). Les stocks, eux, concordent au numéro près (Royaume-Uni
   390 100 des deux côtés, soit la somme exacte des trois serveurs), donc les
   deux vues parlent bien du même catalogue.

   Cet écart de coût ne se voit quasiment pas sur le prix affiché, parce que
   la marge de num express est FIXE et écrase la différence : 261 F de coût
   contre 332 F, c'est 4 300 F contre 4 350 F de prix public, soit 1 %. Et le
   client ne paie jamais ce prix-là de toute façon — getAcckitOtpOffer rappelle
   /otp/servers sans cache au moment d'acheter, et l'assistant d'achat
   recalcule avant d'afficher le bouton. Le balayage sert au classement de la
   liste, pas à la facturation. */

interface LigneBalayage {
  prix: number; // VND, plancher annoncé par /otp/services
  qty: number;
  vip: boolean;
}

/** service AccKit -> pays -> plancher. Un seul balayage pour tout le monde. */
type TableBalayage = Record<string, Record<string, LigneBalayage>>;

/** Slugs AccKit qui nous intéressent — le reste des 1 366 est ignoré. */
const SLUGS_SUIVIS = new Set(Object.values(ACCKIT_OTP_SERVICE));

/** Cent par lot : mesuré 100/100 en 1,6 s sans un seul 429. Monter plus haut
 *  ne sert à rien — ce qui coûte ici n'est pas le débit mais le VOLUME :
 *  chaque réponse pèse 87 Ko (1 366 services), soit 5,8 Mo compressés pour les
 *  193 pays, et c'est le transfert qui fixe les 35 s du balayage. */
const LOT = 100;
const PAUSE_MS = 1_000;
/** Budget de temps. Les pages d'achat sont plafonnées à 60 s (maxDuration) et
 *  doivent encore faire leur rendu : passé ce délai on rend ce qu'on a plutôt
 *  que de laisser la page mourir sur un délai dépassé. 45 s laisse passer le
 *  balayage complet (35 s mesurées) avec de la marge pour le rendu. */
const BUDGET_MS = 45_000;

/* ── Les pays sondés EN PREMIER ──────────────────────────────────────────
   Le budget peut couper le balayage. Dans l'ordre alphabétique d'AccKit, une
   coupure enlèverait les pays en fin d'alphabet — dont le Royaume-Uni et les
   États-Unis, exactement ce qui est arrivé à 1001SMS (sa vue d'ensemble
   s'arrêtait à « Switzerland » et faisait disparaître les deux pays les plus
   demandés).
   On sonde donc d'abord ceux qui comptent : les six que num express vend
   aujourd'hui, l'Europe de l'Ouest (les numéros qui passent le mieux sur
   WhatsApp), l'Afrique de l'Ouest (le marché de num express), puis les gros
   marchés. Tronqué, le catalogue reste utile ; complet, l'ordre ne change
   rien puisque la liste est de toute façon retriée par prix. */
const PAYS_PRIORITAIRES = [
  // Déjà vendus par num express
  "canada", "england", "germany", "france", "portugal", "usa",
  // Europe de l'Ouest
  "netherlands", "belgium", "spain", "italy", "ireland", "austria",
  "switzerland", "sweden", "denmark", "finland", "norway", "poland",
  "greece", "romania", "croatia",
  // Afrique de l'Ouest — le marché de num express
  "benin", "togo", "ivory-coast", "cote-divoire", "senegal", "ghana",
  "nigeria", "cameroon", "burkina-faso", "mali", "niger", "guinea",
  // Gros marchés
  "indonesia", "philippines", "vietnam", "india", "thailand", "malaysia",
  "brazil", "mexico", "colombia", "argentina", "peru", "chile",
  "turkey", "morocco", "egypt", "south-africa", "kenya", "russia", "ukraine",
];

/** Priorité d'abord, le reste ensuite, sans rien perdre ni dupliquer. */
function ordonner(pays: OtpCountry[]): OtpCountry[] {
  const rang = new Map(PAYS_PRIORITAIRES.map((c, i) => [c, i]));
  return [...pays].sort((a, b) => {
    const ra = rang.get(a.country) ?? Number.MAX_SAFE_INTEGER;
    const rb = rang.get(b.country) ?? Number.MAX_SAFE_INTEGER;
    return ra !== rb ? ra - rb : a.country.localeCompare(b.country);
  });
}

async function balayer(): Promise<TableBalayage> {
  const pays = ordonner(await listePays().catch(() => [] as OtpCountry[]));
  const table: TableBalayage = {};
  const echecs: OtpCountry[] = [];
  const limite = Date.now() + BUDGET_MS;

  const avaler = (p: OtpCountry, liste: OtpService[]) => {
    for (const s of liste) {
      if (!SLUGS_SUIVIS.has(s.service) || !(s.qty > 0) || !(s.price_from > 0)) {
        continue;
      }
      (table[s.service] ??= {})[p.country] = {
        prix: s.price_from,
        qty: s.qty,
        vip: s.vip === true,
      };
    }
  };

  const passe = async (liste: OtpCountry[], rattrapage: boolean) => {
    for (let i = 0; i < liste.length; i += LOT) {
      if (Date.now() > limite) {
        console.error(
          `[acckit] balayage interrompu par le budget de ${BUDGET_MS / 1000} s — ${liste.length - i} pays non sondés`,
        );
        return;
      }
      const lot = liste.slice(i, i + LOT);
      const res = await Promise.all(
        lot.map(async (p) => {
          try {
            return { p, liste: await acckitOtp.services(p.country), ok: true };
          } catch {
            // Un pays injoignable ne doit pas vider le catalogue des 192 autres.
            return { p, liste: [] as OtpService[], ok: false };
          }
        }),
      );
      for (const r of res) {
        if (r.ok) avaler(r.p, r.liste);
        else if (!rattrapage) echecs.push(r.p);
      }
      if (i + LOT < liste.length) {
        await new Promise((r) => setTimeout(r, PAUSE_MS));
      }
    }
  };

  await passe(pays, false);

  /* ── Le rattrapage, et pourquoi il est indispensable ───────────────────
     Sans lui, un balayage à moitié raté serait mis en cache pour une heure et
     le catalogue perdrait la moitié de ses pays SANS LA MOINDRE ERREUR
     VISIBLE. C'est arrivé pendant la mise au point : trois balayages coup sur
     coup ont vidé le seau de 240, et Instagram, TikTok, Facebook et Discord
     sont revenus avec ZÉRO pays pendant que WhatsApp en avait 182 — le même
     piège que 1001SMS (trente pays affichés sur quatre-vingt-six).
     Une seconde passe suffit : les échecs viennent du débit, et le seau se
     recharge pendant la première passe. */
  if (echecs.length) {
    console.error(
      `[acckit] ${echecs.length} pays en échec au premier passage — rattrapage`,
    );
    await new Promise((r) => setTimeout(r, 1_500));
    await passe(echecs, true);
  }

  const servis = Object.keys(table).length;
  if (!servis) {
    /* Rien du tout : on LÈVE au lieu de rendre une table vide, sinon Next
       mettrait ce vide en cache pour une heure et la page « Acheter »
       resterait désespérément vide alors que le fournisseur est revenu. */
    throw new AccKitError(
      "API",
      "AccKit n'a rendu aucun service — balayage vide, rien mis en cache.",
    );
  }
  return table;
}

/* Une heure : les prix AccKit bougent par paliers, pas dans la minute comme
   ceux de 1001SMS (+80 % en quelques minutes). Le cache porte sur la table
   ENTIÈRE, pas sur un service : c'est ce qui fait qu'ouvrir WhatsApp puis
   Telegram puis Google ne coûte qu'un seul balayage. */
const tableCache = unstable_cache(balayer, ["acckit:otp:sweep"], {
  revalidate: 3_600,
});

/** Catalogue d'un service, trié par prix croissant (un balayage par heure). */
export async function getAcckitOtpCatalog(
  serviceCode: string,
): Promise<CatalogOffer[]> {
  const slug = ACCKIT_OTP_SERVICE[serviceCode] ?? serviceCode;
  const [table, reglagesBruts, liste] = await Promise.all([
    tableCache(),
    getSettings(),
    listePays().catch(() => [] as OtpCountry[]),
  ]);
  const reglages = reglagesVnd(reglagesBruts);
  const parPays = table[slug];
  if (!parPays) return [];

  const index = new Map(liste.map((p) => [p.country, p]));
  const out: CatalogOffer[] = [];
  for (const [slugPays, l] of Object.entries(parPays)) {
    const p = index.get(slugPays) ?? {
      country: slugPays,
      name: slugPays,
      prefix: "",
      iso: "",
    };
    out.push({
      countryCode: p.country,
      countryName: nomPays(p.country, p.name),
      iso: p.iso ? p.iso.toLowerCase() : null,
      /* Le serveur n'est PAS connu ici : le balayage ne le donne pas. Il est
         choisi au moment d'acheter, par getAcckitOtpOffer, sur des données
         fraîches. Annoncer un serveur depuis le cache reviendrait à acheter
         sur une disponibilité vieille d'une heure. */
      providerId: null,
      serviceCode,
      serviceName: serviceLabel(serviceCode),
      rawCost: l.prix,
      count: l.qty,
      priceXof: computePublicPriceXof(
        l.prix,
        reglages,
        `${serviceCode}:${p.country}`,
      ),
    });
  }
  out.sort((a, b) => a.priceXof - b.priceXof);
  return out;
}

/**
 * Offre exacte au moment de l'achat — appel FRAIS, jamais de cache : c'est
 * elle qui choisit le serveur réellement acheté et le prix réellement payé.
 */
export async function getAcckitOtpOffer(
  serviceCode: string,
  countrySlug: string,
): Promise<CatalogOffer | null> {
  const slug = ACCKIT_OTP_SERVICE[serviceCode] ?? serviceCode;
  const [lignes, reglagesBruts, liste] = await Promise.all([
    acckitOtp.servers(countrySlug, slug),
    getSettings(),
    listePays().catch(() => [] as OtpCountry[]),
  ]);
  const l = choisirServeur(lignes);
  if (!l) return null;
  const p = liste.find((x) => x.country === countrySlug) ?? {
    country: countrySlug,
    name: countrySlug,
    prefix: "",
    iso: "",
  };
  return offreDepuisServeur(serviceCode, p, l, reglagesVnd(reglagesBruts));
}
