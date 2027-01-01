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

   Première version de ce code : une règle maison qui triait sur le champ
   `rate`. La documentation officielle d'AccKit (version 2026-09-30, fournie
   le 2027-01-01) a montré que c'était doublement faux.

   D'abord le champ. `rate` est le taux publié par le fournisseur en AMONT, et
   « `0` when not published » — zéro veut dire « pas de chiffre », pas « aucun
   code ne passe ». La règle écartait donc des serveurs parfaitement bons :
   au Bénin virtual34, au Royaume-Uni virtual66. C'est mot pour mot le travers
   déjà payé avec le `deliverability` de 1001SMS, une valeur par défaut prise
   pour une mesure. La doc désigne d'ailleurs le bon champ : « Prefer
   ve_rate ».

   Ensuite la stabilité. Relevé deux fois à une heure d'intervalle sur
   canada/whatsapp, `rate` donne :

       virtual8    65,85 %  ->  36,17 %
       virtual66   47,96 %  ->  68,97 %
       virtual12   26,32 %  ->  19,28 %

   Bâtir un choix ferme sur un signal qui double ou se divise par deux dans
   l'heure, c'est tirer à pile ou face en croyant mesurer.

   La bonne réponse était sous les yeux : « /servers is authoritative ».
   AccKit classe DÉJÀ ses lignes, et sa règle de classement est documentée —
   d'abord les serveurs neufs épinglés, puis `ve_rate` ≥ 45, puis les non
   mesurés dont le prix reste sous 1,3 fois le moins cher, puis `ve_rate`
   20–44, puis les non mesurés plus chers, et enfin `ve_rate` < 20. Ce
   classement s'appuie sur `ve_rate`, c'est-à-dire sur les commandes réelles
   d'AccKit sur sept jours glissants — une vraie mesure, pas une annonce de
   fournisseur.

   On suit donc ce classement, avec une seule nuance, celle que la doc
   recommande elle-même : écarter les lignes `ghim: true`, des serveurs tout
   neufs poussés en tête AVANT d'avoir la moindre statistique. « If you want a
   server with a track record, take the first row with `ghim: false` and a
   `ve_rate`. »

   Pourquoi ne pas filtrer sur `ve_rate` nous-mêmes : il est `null` sur 24 des
   28 lignes relevées, et les 4 restantes sont à 0 avec seulement trois
   commandes derrière elles. Il n'y a pas encore de quoi trancher. Ce champ se
   remplira à mesure qu'AccKit vendra, et la règle en profitera alors
   automatiquement, sans rien changer ici : une ligne éprouvée remonte d'
   elle-même dans leur classement.

   Ce que ça donne en pratique : `vip2` dans la plupart des pays, parce qu'il
   est à la fois non mesuré et le moins cher, donc placé en tête par le
   groupe 3 du classement. Même conclusion que la toute première version du
   code dans ces cas-là, mais pour une raison solide cette fois — et surtout,
   des conclusions DIFFÉRENTES là où ça compte.

   Trois relevés du 2027-01-01 qui le montrent :

   - Bénin, virtual34 à 325 F contre vip2 à 547 F. L'ancienne règle écartait
     virtual34 sur son `rate: 0` — un taux non publié, pas un taux nul. Elle
     payait donc 68 % plus cher pour rien. Idem au Nigéria, 241 F contre 337 F.

   - Indonésie, AccKit classe `vip2` DERNIER sur six, alors qu'il est le moins
     cher de tous (4 067 VND contre 9 135). Ce n'est pas une question de prix :
     vérifié, ce compte n'a AUCUNE remise, les prix catalogue sont les nôtres.
     C'est son `ve_rate` à 0 sur trois commandes terminées — AccKit a constaté
     que cette ligne ne livre pas, et la déclasse. Suivre leur classement nous
     fait prendre virtual58 ; l'ancienne règle, qui ne regardait que le prix,
     aurait acheté la ligne que le fournisseur lui-même sait mauvaise.

   - Philippines, `vip2` est retenu bien que virtual66 soit proche en prix :
     les trois `virtual` y ont un `ve_rate` à 0.

   Autrement dit, ce classement porte une information qu'on n'a pas les moyens
   de reconstituer : AccKit mesure ses propres commandes, sur tous ses clients,
   là où num express n'aurait que les siennes.

   Le serveur retenu est enregistré sur chaque vente (colonne `operator`) :
   c'est ce qui permettra de mesurer `vip2` sur NOS ventes, la mesure qui a
   manqué en septembre et qui a coûté 678 ventes à 8 % de réussite. */

/** Au-dessus, `ve_rate` est une référence sérieuse selon la doc — c'est le
 *  seuil qu'AccKit utilise lui-même pour son deuxième groupe de classement. */
const VE_RATE_EPROUVE = 45;

export function choisirServeur(lignes: OtpServer[]): OtpServer | null {
  /* On ne filtre PAS sur `qty` au-delà de zéro : la doc prévient que vip3 et
     vip4 annoncent toujours `1`, leurs fournisseurs ne publiant aucun stock.
     Les écarter sur un stock faible reviendrait à les supprimer du
     catalogue. Et de toute façon, /servers ne liste que ce qui est achetable
     à l'instant : une ligne épuisée en est retirée pendant 5 min, puis
     30 min, puis 2 h si elle continue. */
  const dispo = lignes.filter((l) => l.price > 0 && l.server && l.qty !== 0);
  if (!dispo.length) return null;

  /* Les serveurs neufs épinglés passent devant sans rien avoir prouvé. */
  const classees = dispo.filter((l) => !l.ghim);
  const pool = classees.length ? classees : dispo;

  /* Une piste avec un historique sérieux, si elle existe. */
  const eprouvee = pool.find(
    (l) => typeof l.ve_rate === "number" && l.ve_rate >= VE_RATE_EPROUVE,
  );
  if (eprouvee) return eprouvee;

  /* Sinon le classement d'AccKit fait foi : la première ligne. */
  return pool[0];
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
    /* Le badge montré au CLIENT ne peut s'appuyer que sur `ve_rate`, la
       mesure réelle d'AccKit sur ses propres commandes. Surtout pas sur
       `rate`, le taux annoncé en amont : afficher « Fiable » d'après un
       chiffre dont le 0 veut dire « non publié » et qui double dans l'heure
       serait mentir au client — c'est la leçon du badge « Fiable » de
       HeroSMS, décerné aux Pays-Bas et leurs 693 000 numéros pour 3 % de
       codes livrés. Aujourd'hui `ve_rate` est null presque partout, donc
       aucun badge ne s'affiche : c'est honnête, et ça se remplira. */
    successRate: typeof l.ve_rate === "number" ? l.ve_rate : undefined,
    reliable: typeof l.ve_rate === "number" && l.ve_rate >= VE_RATE_EPROUVE,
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
