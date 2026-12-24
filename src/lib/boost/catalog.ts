// Catalogue « Boost » CURATED (façon ExoBooster) : sélection FIABLE de services
// Peakerr, 1-2 niveaux de qualité, prix de VENTE clair en F CFA (par 1000).
// `peakerrServiceId` = ID réel Peakerr (re-vérifié contre la liste live le
// 2026-12-22 : 10 IDs morts remplacés, Peakerr les avait supprimés → « ID
// invalid » à la commande). `costPer1000Xof` = coût Peakerr réel en F CFA
// (≈ tarif USD × 620) — sert à GARANTIR un bénéfice minimum par commande (voir
// boostPriceXof). À rafraîchir si Peakerr change ses tarifs.

export interface BoostTier {
  key: string;
  label: string;
  peakerrServiceId: number;
  min: number;
  max: number;
  pricePer1000Xof: number;
  /** Coût Peakerr réel en F CFA / 1000 (pour le plancher de bénéfice). */
  costPer1000Xof: number;
  eta: string;
  refill: string;
}
export interface BoostService {
  key: string;
  label: string;
  linkHint: string;
  tiers: BoostTier[];
}
export interface BoostNetwork {
  key: string;
  label: string;
  icon: string; // code logo (ServiceIcon) : lf, ig, fb, tg, yt, wa
  services: BoostService[];
}

export const BOOST_CATALOG: BoostNetwork[] = [
  {
    key: "tiktok",
    label: "TikTok",
    icon: "lf",
    services: [
      {
        key: "followers",
        label: "Followers",
        linkHint: "Lien de ton PROFIL TikTok (ex. tiktok.com/@ton_compte)",
        tiers: [
          { key: "moyenne", label: "Standard · faible perte · recharge 30 j", peakerrServiceId: 30159, min: 500, max: 500000, pricePer1000Xof: 3200, costPer1000Xof: 680, eta: "0-1h", refill: "30 jours" },
          { key: "haute", label: "Haute qualité · réels · recharge", peakerrServiceId: 25166, min: 500, max: 500000, pricePer1000Xof: 4000, costPer1000Xof: 685, eta: "0-1h", refill: "10 jours" },
        ],
      },
      {
        key: "likes",
        label: "J'aime",
        linkHint: "Lien de la VIDÉO TikTok",
        tiers: [
          { key: "standard", label: "Haute qualité · sans chute", peakerrServiceId: 42150, min: 100, max: 100000, pricePer1000Xof: 500, costPer1000Xof: 110, eta: "0-1h", refill: "Non" },
        ],
      },
      {
        key: "vues",
        label: "Vues",
        linkHint: "Lien de la VIDÉO TikTok",
        tiers: [
          { key: "standard", label: "Standard", peakerrServiceId: 4720, min: 1000, max: 1000000, pricePer1000Xof: 100, costPer1000Xof: 10, eta: "0-1h", refill: "Non" },
        ],
      },
      {
        key: "partages",
        label: "Partages",
        linkHint: "Lien de la VIDÉO TikTok",
        tiers: [
          { key: "standard", label: "Réels · sans chute", peakerrServiceId: 10137, min: 100, max: 1000000, pricePer1000Xof: 300, costPer1000Xof: 200, eta: "0-1h", refill: "Non" },
        ],
      },
      {
        key: "saves",
        label: "Enregistrements",
        linkHint: "Lien de la VIDÉO TikTok",
        tiers: [
          { key: "standard", label: "Standard", peakerrServiceId: 26328, min: 100, max: 1000000, pricePer1000Xof: 200, costPer1000Xof: 50, eta: "0-1h", refill: "Non" },
        ],
      },
    ],
  },
  {
    key: "instagram",
    label: "Instagram",
    icon: "ig",
    services: [
      {
        key: "followers",
        label: "Followers",
        linkHint: "Lien de ton PROFIL Instagram",
        tiers: [
          { key: "moyenne", label: "Standard · faible perte · recharge 30 j", peakerrServiceId: 31347, min: 500, max: 500000, pricePer1000Xof: 2500, costPer1000Xof: 850, eta: "0-1h", refill: "30 jours" },
          { key: "haute", label: "Haute qualité · faible perte · recharge à vie", peakerrServiceId: 31351, min: 500, max: 500000, pricePer1000Xof: 3500, costPer1000Xof: 1060, eta: "0-1h", refill: "À vie" },
        ],
      },
      {
        key: "likes",
        label: "J'aime",
        linkHint: "Lien de la PUBLICATION Instagram",
        tiers: [
          { key: "standard", label: "Standard", peakerrServiceId: 30776, min: 100, max: 100000, pricePer1000Xof: 400, costPer1000Xof: 110, eta: "0-1h", refill: "Non" },
        ],
      },
      {
        key: "vues",
        label: "Vues (Reels/Vidéo)",
        linkHint: "Lien de la VIDÉO / du REEL Instagram",
        tiers: [
          { key: "standard", label: "Standard", peakerrServiceId: 31766, min: 1000, max: 500000, pricePer1000Xof: 100, costPer1000Xof: 2, eta: "0-1h", refill: "Non" },
        ],
      },
      {
        key: "vues_story",
        label: "Vues de story",
        linkHint: "Lien de ta STORY Instagram",
        tiers: [
          { key: "standard", label: "Toutes les stories", peakerrServiceId: 10564, min: 1000, max: 500000, pricePer1000Xof: 170, costPer1000Xof: 3, eta: "0-1h", refill: "Non" },
        ],
      },
      {
        key: "commentaires",
        label: "Commentaires",
        linkHint: "Lien de la PUBLICATION Instagram",
        tiers: [
          { key: "standard", label: "Aléatoires · sans chute", peakerrServiceId: 26586, min: 50, max: 10000, pricePer1000Xof: 4000, costPer1000Xof: 2800, eta: "0-1h", refill: "Non" },
        ],
      },
    ],
  },
  {
    key: "facebook",
    label: "Facebook",
    icon: "fb",
    services: [
      {
        key: "followers",
        label: "Abonnés de page",
        linkHint: "Lien de ta PAGE Facebook",
        tiers: [
          { key: "standard", label: "Haute qualité · réels · recharge", peakerrServiceId: 32265, min: 500, max: 100000, pricePer1000Xof: 1600, costPer1000Xof: 210, eta: "0-1h", refill: "Oui" },
        ],
      },
      {
        key: "profil",
        label: "Abonnés de profil",
        linkHint: "Lien de ton PROFIL Facebook",
        tiers: [
          { key: "standard", label: "Haute qualité · réels · monde", peakerrServiceId: 32262, min: 500, max: 500000, pricePer1000Xof: 2400, costPer1000Xof: 110, eta: "0-1h", refill: "Non" },
        ],
      },
      {
        key: "likes",
        label: "J'aime de publication",
        linkHint: "Lien de la PUBLICATION Facebook",
        tiers: [
          { key: "standard", label: "Haute qualité · recharge", peakerrServiceId: 32255, min: 100, max: 100000, pricePer1000Xof: 800, costPer1000Xof: 100, eta: "0-1h", refill: "Oui" },
        ],
      },
      {
        key: "reactions",
        label: "Réactions (emoji)",
        linkHint: "Lien de la PUBLICATION Facebook",
        tiers: [
          { key: "standard", label: "J'aime / J'adore", peakerrServiceId: 32256, min: 100, max: 500000, pricePer1000Xof: 400, costPer1000Xof: 70, eta: "0-30 min", refill: "Non" },
        ],
      },
      {
        key: "group",
        label: "Membres de groupe",
        linkHint: "Lien de ton GROUPE Facebook",
        tiers: [
          { key: "standard", label: "Haute qualité · réels · faible perte", peakerrServiceId: 33440, min: 100, max: 50000, pricePer1000Xof: 950, costPer1000Xof: 200, eta: "0-1h", refill: "Non" },
        ],
      },
      {
        key: "vues",
        label: "Vues vidéo / Reel",
        linkHint: "Lien de la VIDÉO / du REEL Facebook",
        tiers: [
          { key: "standard", label: "Sans chute · recharge", peakerrServiceId: 32194, min: 1000, max: 1000000, pricePer1000Xof: 150, costPer1000Xof: 20, eta: "0-1h", refill: "Oui" },
        ],
      },
      {
        key: "commentaires",
        label: "Commentaires",
        linkHint: "Lien de la PUBLICATION Facebook",
        tiers: [
          { key: "standard", label: "Aléatoires", peakerrServiceId: 33700, min: 50, max: 100000, pricePer1000Xof: 2000, costPer1000Xof: 930, eta: "0-1h", refill: "Non" },
        ],
      },
    ],
  },
  {
    key: "telegram",
    label: "Telegram",
    icon: "tg",
    services: [
      {
        key: "membres",
        label: "Membres (canal/groupe)",
        linkHint: "Lien de ton CANAL ou GROUPE Telegram",
        tiers: [
          { key: "standard", label: "Recharge 30 j · rapide", peakerrServiceId: 31029, min: 500, max: 500000, pricePer1000Xof: 1600, costPer1000Xof: 190, eta: "0-1h", refill: "30 jours" },
        ],
      },
      {
        key: "vues",
        label: "Vues de post",
        linkHint: "Lien du POST Telegram",
        tiers: [
          { key: "standard", label: "Standard", peakerrServiceId: 15974, min: 1000, max: 500000, pricePer1000Xof: 100, costPer1000Xof: 3, eta: "0-1h", refill: "Non" },
        ],
      },
      {
        key: "reactions",
        label: "Réactions",
        linkHint: "Lien du POST Telegram",
        tiers: [
          { key: "standard", label: "Premium", peakerrServiceId: 15396, min: 100, max: 100000, pricePer1000Xof: 300, costPer1000Xof: 60, eta: "Instantané", refill: "Non" },
        ],
      },
      {
        key: "partages",
        label: "Partages de post",
        linkHint: "Lien du POST Telegram",
        tiers: [
          { key: "standard", label: "Réels", peakerrServiceId: 16052, min: 100, max: 100000, pricePer1000Xof: 200, costPer1000Xof: 10, eta: "0-1h", refill: "Non" },
        ],
      },
    ],
  },
  {
    key: "youtube",
    label: "YouTube",
    icon: "yt",
    services: [
      {
        key: "abonnes",
        label: "Abonnés",
        linkHint: "Lien de ta CHAÎNE YouTube",
        tiers: [
          { key: "standard", label: "Rapide", peakerrServiceId: 22464, min: 100, max: 100000, pricePer1000Xof: 2000, costPer1000Xof: 20, eta: "0-6h", refill: "Non" },
        ],
      },
      {
        key: "vues",
        label: "Vues",
        linkHint: "Lien de la VIDÉO YouTube",
        tiers: [
          { key: "standard", label: "Standard", peakerrServiceId: 30204, min: 500, max: 500000, pricePer1000Xof: 1500, costPer1000Xof: 510, eta: "0-1h", refill: "Non" },
        ],
      },
      {
        key: "likes",
        label: "J'aime",
        linkHint: "Lien de la VIDÉO YouTube",
        tiers: [
          { key: "standard", label: "Sans chute · recharge 30 j", peakerrServiceId: 32112, min: 100, max: 100000, pricePer1000Xof: 1500, costPer1000Xof: 550, eta: "0-1h", refill: "30 jours" },
        ],
      },
      {
        key: "commentaires",
        label: "Commentaires",
        linkHint: "Lien de la VIDÉO YouTube",
        tiers: [
          { key: "standard", label: "Personnalisés · sans chute", peakerrServiceId: 32839, min: 50, max: 100000, pricePer1000Xof: 8100, costPer1000Xof: 1370, eta: "0-1h", refill: "Non" },
        ],
      },
    ],
  },
  {
    key: "whatsapp",
    label: "WhatsApp",
    icon: "wa",
    services: [
      {
        key: "membres",
        label: "Abonnés de canal",
        linkHint: "Lien de ton CANAL WhatsApp",
        tiers: [
          { key: "standard", label: "Standard", peakerrServiceId: 33597, min: 100, max: 20000, pricePer1000Xof: 2400, costPer1000Xof: 180, eta: "0-6h", refill: "Non" },
        ],
      },
      {
        key: "reactions",
        label: "Réactions",
        linkHint: "Lien du POST WhatsApp",
        tiers: [
          { key: "standard", label: "Emoji aléatoire", peakerrServiceId: 33599, min: 100, max: 20000, pricePer1000Xof: 300, costPer1000Xof: 40, eta: "0-6h", refill: "Non" },
        ],
      },
    ],
  },
];

/** Un service est activable seulement si son ID Peakerr est renseigné (> 0). */
export function tierIsLive(t: BoostTier): boolean {
  return t.peakerrServiceId > 0;
}

/** Retrouve un palier précis (réseau + service + tier). */
export function findTier(
  network: string,
  service: string,
  tier: string,
): { network: BoostNetwork; service: BoostService; tier: BoostTier } | null {
  const n = BOOST_CATALOG.find((x) => x.key === network);
  const s = n?.services.find((x) => x.key === service);
  const t = s?.tiers.find((x) => x.key === tier);
  if (!n || !s || !t) return null;
  return { network: n, service: s, tier: t };
}

/**
 * Bénéfice minimum GARANTI par commande, en F CFA. Mis à 0 le 2026-12-24 : on
 * facture désormais un prix 100 % PROPORTIONNEL (comme ExoBooster), sans
 * plancher qui gonflait les petites commandes (100 abonnés FB = 160 F, plus
 * 2 025 F). Comme `pricePer1000Xof` > `costPer1000Xof` sur chaque service, on ne
 * vend jamais à perte même sans plancher. Remettre une valeur > 0 réactiverait
 * le plancher.
 */
export const MIN_PROFIT_XOF = 0;

/** Prix de vente en F CFA pour une quantité (arrondi au multiple de 5). */
export function boostPriceXof(tier: BoostTier, quantity: number): number {
  const saleRaw = (quantity / 1000) * tier.pricePer1000Xof;
  const costRaw = (quantity / 1000) * tier.costPer1000Xof;
  // Prix proportionnel ; le max avec « coût + plancher » protège d'une vente à
  // perte (plancher à 0 → prix = prix de vente proportionnel).
  const price = Math.max(saleRaw, costRaw + MIN_PROFIT_XOF);
  return Math.max(5, Math.ceil(price / 5) * 5);
}
