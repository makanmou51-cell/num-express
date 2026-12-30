// Catalogue « Boost » CURATED (façon ExoBooster) : sélection FIABLE de services
// SMM, 1-2 niveaux de qualité, prix de VENTE clair en F CFA (par 1000).
//
// ── Deux fournisseurs, un seul catalogue ────────────────────────────────
// Chaque palier porte l'ID de service des DEUX panels (AccKit et Peakerr).
// `BOOST_PROVIDER` décide lequel sert, et `resolveCatalog()` aplatit le tout
// avant de l'envoyer au navigateur. Un palier sans bloc pour le fournisseur
// actif disparaît simplement de la boutique — c'est ainsi qu'on retire un
// service qu'AccKit ne peut pas servir à un prix tenable, sans toucher au reste.
//
// ── AccKit (fournisseur actif depuis le 2026-12-29) ─────────────────────
// Les 27 IDs ci-dessous ont été vérifiés un par un contre la liste live du
// 2026-12-29 (5 728 services) : tous existent, tous sont de type « Default »
// (seul type commandable), et tous laissent une marge positive.
// `costPer1000Xof` = rate AccKit (VND/1000) ÷ ACCKIT_VND_PER_XOF.
//
// ATTENTION, deux pièges d'AccKit :
//   • LES NOMS MENTENT SUR LE REFILL. « [Refill: 30D] » dans le nom ne veut
//     rien dire : #10509 l'affiche alors que son flag API `refill` est faux.
//     Les libellés `refill` ci-dessous suivent le FLAG, jamais le nom.
//   • LE REFILL N'EST PAS AUTOMATISABLE. L'API AccKit n'a pas d'action
//     `refill` (voir provider.ts). Au mieux on recharge À LA MAIN depuis
//     acckit.com/buff-like/history — d'où « Sur demande » et jamais « 30 jours ».
//
// ── Peakerr (en réserve) ────────────────────────────────────────────────
// IDs re-vérifiés le 2026-12-22 (10 IDs morts remplacés : Peakerr supprime
// régulièrement des services, et une commande sur un ID supprimé échoue avec
// « ID invalid »). Coûts en F CFA ≈ tarif USD × 620.

import type { BoostProviderKey } from "@/lib/boost/provider";

/** Ce qu'un fournisseur propose pour un palier donné. */
export interface BoostProviderOffer {
  /** ID du service chez CE fournisseur. */
  serviceId: number;
  min: number;
  max: number;
  /** Coût réel du fournisseur, en F CFA / 1000. Ne sort jamais du serveur. */
  costPer1000Xof: number;
  /**
   * Prix de vente propre à ce fournisseur, quand son coût interdit le prix
   * commun. Absent = on garde `pricePer1000Xof` du palier.
   */
  pricePer1000Xof?: number;
  eta: string;
  refill: string;
}

/** Un palier du catalogue : le prix public, et l'offre de chaque fournisseur. */
export interface BoostCatalogTier {
  key: string;
  label: string;
  /** Prix de vente commun, en F CFA / 1000. */
  pricePer1000Xof: number;
  acckit?: BoostProviderOffer;
  peakerr?: BoostProviderOffer;
}
export interface BoostCatalogService {
  key: string;
  label: string;
  linkHint: string;
  /**
   * Service SUSPENDU : la raison, affichée au client. Sert quand la
   * livraison ne part plus alors que le catalogue est techniquement bon —
   * typiquement un blocage côté réseau social, qui touche TOUS les
   * fournisseurs à la fois. Le service reste visible mais n'est plus
   * commandable : le client comprend pourquoi, au lieu de voir le produit
   * disparaître sans explication. Laisser vide = service normal.
   */
  paused?: string;
  tiers: BoostCatalogTier[];
}
export interface BoostCatalogNetwork {
  key: string;
  label: string;
  icon: string; // code logo (ServiceIcon) : lf, ig, fb, tg, yt, wa
  services: BoostCatalogService[];
}

/* ── Formes RÉSOLUES ────────────────────────────────────────────────────
   Ce que reçoit le navigateur : fournisseur déjà choisi, et SANS le coût ni
   l'ID du service. Publier notre coût dans le HTML reviendrait à afficher
   nos marges à n'importe quel concurrent qui ouvre la page. */
export interface BoostTier {
  key: string;
  label: string;
  min: number;
  max: number;
  pricePer1000Xof: number;
  eta: string;
  refill: string;
}
export interface BoostService {
  key: string;
  label: string;
  linkHint: string;
  /** Raison de la suspension, ou absent si le service est commandable. */
  paused?: string;
  tiers: BoostTier[];
}
export interface BoostNetwork {
  key: string;
  label: string;
  icon: string;
  services: BoostService[];
}

/** Palier résolu côté SERVEUR : avec de quoi commander et vérifier la marge. */
export interface BoostOrderableTier extends BoostTier {
  serviceId: number;
  costPer1000Xof: number;
}

export const BOOST_CATALOG: BoostCatalogNetwork[] = [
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
          {
            key: "moyenne",
            label: "Standard · comptes de qualité",
            pricePer1000Xof: 3200,
            acckit: { serviceId: 10509, min: 500, max: 500000, costPer1000Xof: 839, eta: "0-2h", refill: "Non" },
            peakerr: { serviceId: 30159, min: 500, max: 500000, costPer1000Xof: 680, eta: "0-1h", refill: "30 jours" },
          },
          {
            key: "haute",
            label: "Haute qualité · rapide · rechargeable",
            pricePer1000Xof: 4000,
            acckit: { serviceId: 10096, min: 500, max: 100000, costPer1000Xof: 1554, eta: "0-1h", refill: "Sur demande" },
            peakerr: { serviceId: 25166, min: 500, max: 500000, costPer1000Xof: 685, eta: "0-1h", refill: "10 jours" },
          },
        ],
      },
      {
        key: "likes",
        label: "J'aime",
        linkHint: "Lien de la VIDÉO TikTok",
        tiers: [
          {
            key: "standard",
            label: "Haute qualité · rechargeable",
            pricePer1000Xof: 500,
            // AccKit coûte 513 F/1k ici, soit PLUS que le prix Peakerr (500 F) :
            // un prix spécifique est obligatoire, sinon chaque vente perd 13 F.
            acckit: { serviceId: 8062, min: 100, max: 100000, costPer1000Xof: 513, pricePer1000Xof: 700, eta: "0-1h", refill: "Sur demande" },
            peakerr: { serviceId: 42150, min: 100, max: 100000, costPer1000Xof: 110, eta: "0-1h", refill: "Non" },
          },
        ],
      },
      {
        key: "vues",
        label: "Vues",
        linkHint: "Lien de la VIDÉO TikTok",
        tiers: [
          {
            key: "standard",
            label: "Standard",
            pricePer1000Xof: 100,
            acckit: { serviceId: 4430, min: 1000, max: 1000000, costPer1000Xof: 53, eta: "0-1h", refill: "Non" },
            peakerr: { serviceId: 4720, min: 1000, max: 1000000, costPer1000Xof: 10, eta: "0-1h", refill: "Non" },
          },
        ],
      },
      {
        key: "partages",
        label: "Partages",
        linkHint: "Lien de la VIDÉO TikTok",
        tiers: [
          {
            key: "standard",
            label: "Réels · sans chute",
            pricePer1000Xof: 300,
            acckit: { serviceId: 6208, min: 100, max: 1000000, costPer1000Xof: 155, eta: "0-1h", refill: "Non" },
            peakerr: { serviceId: 10137, min: 100, max: 1000000, costPer1000Xof: 200, eta: "0-1h", refill: "Non" },
          },
        ],
      },
      {
        key: "saves",
        label: "Enregistrements",
        linkHint: "Lien de la VIDÉO TikTok",
        tiers: [
          {
            key: "standard",
            label: "Standard",
            pricePer1000Xof: 200,
            acckit: { serviceId: 54, min: 100, max: 1000000, costPer1000Xof: 10, eta: "0-1h", refill: "Non" },
            peakerr: { serviceId: 26328, min: 100, max: 1000000, costPer1000Xof: 50, eta: "0-1h", refill: "Non" },
          },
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
          {
            key: "moyenne",
            label: "Standard · rapide",
            pricePer1000Xof: 2500,
            acckit: { serviceId: 7790, min: 500, max: 500000, costPer1000Xof: 323, eta: "0-2h", refill: "Non" },
            peakerr: { serviceId: 31347, min: 500, max: 500000, costPer1000Xof: 850, eta: "0-1h", refill: "30 jours" },
          },
          {
            key: "haute",
            label: "Haute qualité · rechargeable",
            pricePer1000Xof: 3500,
            acckit: { serviceId: 6594, min: 500, max: 100000, costPer1000Xof: 2330, eta: "0-2h", refill: "Sur demande" },
            peakerr: { serviceId: 31351, min: 500, max: 500000, costPer1000Xof: 1060, eta: "0-1h", refill: "À vie" },
          },
        ],
      },
      {
        key: "likes",
        label: "J'aime",
        linkHint: "Lien de la PUBLICATION Instagram",
        tiers: [
          {
            key: "standard",
            label: "Standard · rechargeable",
            pricePer1000Xof: 400,
            acckit: { serviceId: 7508, min: 100, max: 100000, costPer1000Xof: 192, eta: "0-1h", refill: "Sur demande" },
            peakerr: { serviceId: 30776, min: 100, max: 100000, costPer1000Xof: 110, eta: "0-1h", refill: "Non" },
          },
        ],
      },
      {
        key: "vues",
        label: "Vues (Reels/Vidéo)",
        linkHint: "Lien de la VIDÉO / du REEL Instagram",
        tiers: [
          {
            key: "standard",
            label: "Standard",
            pricePer1000Xof: 100,
            acckit: { serviceId: 339, min: 1000, max: 500000, costPer1000Xof: 1, eta: "0-1h", refill: "Non" },
            peakerr: { serviceId: 31766, min: 1000, max: 500000, costPer1000Xof: 2, eta: "0-1h", refill: "Non" },
          },
        ],
      },
      {
        key: "vues_story",
        label: "Vues de story",
        linkHint: "Lien de ta STORY Instagram",
        tiers: [
          {
            key: "standard",
            label: "Toutes les stories",
            pricePer1000Xof: 170,
            acckit: { serviceId: 312, min: 1000, max: 500000, costPer1000Xof: 4, eta: "0-1h", refill: "Non" },
            peakerr: { serviceId: 10564, min: 1000, max: 500000, costPer1000Xof: 3, eta: "0-1h", refill: "Non" },
          },
        ],
      },
      {
        key: "commentaires",
        label: "Commentaires",
        linkHint: "Lien de la PUBLICATION Instagram",
        tiers: [
          {
            key: "standard",
            label: "Aléatoires · sans chute",
            pricePer1000Xof: 4000,
            acckit: { serviceId: 10314, min: 50, max: 10000, costPer1000Xof: 466, eta: "0-1h", refill: "Non" },
            peakerr: { serviceId: 26586, min: 50, max: 10000, costPer1000Xof: 2800, eta: "0-1h", refill: "Non" },
          },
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
          {
            key: "standard",
            label: "Haute qualité · réels · rechargeable",
            pricePer1000Xof: 1600,
            acckit: { serviceId: 8850, min: 500, max: 100000, costPer1000Xof: 466, eta: "0-3h", refill: "Sur demande" },
            peakerr: { serviceId: 32265, min: 500, max: 100000, costPer1000Xof: 210, eta: "0-1h", refill: "Oui" },
          },
        ],
      },
      {
        key: "profil",
        label: "Abonnés de profil",
        linkHint: "Lien de ton PROFIL Facebook",
        tiers: [
          {
            key: "standard",
            label: "Haute qualité · réels · monde",
            pricePer1000Xof: 2400,
            acckit: { serviceId: 10045, min: 500, max: 500000, costPer1000Xof: 746, eta: "0-2h", refill: "Sur demande" },
            peakerr: { serviceId: 32262, min: 500, max: 500000, costPer1000Xof: 110, eta: "0-1h", refill: "Non" },
          },
        ],
      },
      {
        key: "likes",
        label: "J'aime de publication",
        linkHint: "Lien de la PUBLICATION Facebook",
        tiers: [
          {
            key: "standard",
            label: "Haute qualité",
            pricePer1000Xof: 800,
            // Service verifie EN DIRECT le 2026-12-30 : commande de 1 000
            // j'aime passee a la main sur le panneau AccKit, livree et
            // TERMINEE en ~1 h. Les deux services voisins (#8010 a 5K/jour et
            // #4350 a 10K/jour, tous deux « Max: 100K ») acceptent la commande,
            // ne livrent rien, puis se font annuler par AccKit : ils ont l'air
            // bons dans l'API et sont morts en pratique. Ne pas y revenir.
            // ATTENTION : max 20 000 par commande, c'est la limite du service.
            acckit: { serviceId: 8039, min: 100, max: 20000, costPer1000Xof: 145, eta: "0-1h", refill: "Non" },
            peakerr: { serviceId: 32255, min: 100, max: 100000, costPer1000Xof: 100, eta: "0-1h", refill: "Oui" },
          },
        ],
      },
      {
        key: "reactions",
        label: "Réactions (emoji)",
        linkHint: "Lien de la PUBLICATION Facebook",
        // Toujours ferme, mais plus pour la raison d'hier : les j'aime
        // remarchent (service #8039). Les reactions sont desormais branchees
        // sur la MEME famille de services (#7964, « Max: 20K / 10K par jour »),
        // celle qui livre. Il reste a le prouver par une commande reelle avant
        // de rouvrir a la vente : on ne vend pas sur une deduction.
        paused:
          "Les réactions emoji sont en vérification chez notre fournisseur. " +
          "En attendant, « J'aime de publication » fonctionne normalement.",
        tiers: [
          {
            key: "standard",
            // AccKit vend un service par emoji : il n'existe AUCUN service
            // « aléatoire » ou « mixte ». On annonce donc le cœur, qui est ce
            // qu'on commande vraiment, plutôt qu'un mélange inexistant.
            label: "J'adore ❤️",
            pricePer1000Xof: 400,
            // #7964 au lieu de #2936 : 155 F au lieu de 254 F pour 1 000, et
            // surtout la famille « Max: 20K / 10K par jour » qui livre.
            acckit: { serviceId: 7964, min: 100, max: 20000, costPer1000Xof: 155, eta: "0-1h", refill: "Non" },
            peakerr: { serviceId: 32256, min: 100, max: 500000, costPer1000Xof: 70, eta: "0-30 min", refill: "Non" },
          },
        ],
      },
      {
        key: "group",
        label: "Membres de groupe",
        linkHint: "Lien de ton GROUPE Facebook",
        tiers: [
          {
            key: "standard",
            label: "Haute qualité · réels · faible perte",
            pricePer1000Xof: 950,
            acckit: { serviceId: 7878, min: 100, max: 50000, costPer1000Xof: 329, eta: "0-3h", refill: "Non" },
            peakerr: { serviceId: 33440, min: 100, max: 50000, costPer1000Xof: 200, eta: "0-1h", refill: "Non" },
          },
        ],
      },
      {
        key: "vues",
        label: "Vues vidéo / Reel",
        linkHint: "Lien de la VIDÉO / du REEL Facebook",
        tiers: [
          {
            key: "standard",
            label: "Reels · sans chute",
            pricePer1000Xof: 150,
            acckit: { serviceId: 9604, min: 1000, max: 1000000, costPer1000Xof: 24, eta: "0-1h", refill: "Non" },
            peakerr: { serviceId: 32194, min: 1000, max: 1000000, costPer1000Xof: 20, eta: "0-1h", refill: "Oui" },
          },
        ],
      },
      {
        key: "commentaires",
        label: "Commentaires",
        linkHint: "Lien de la PUBLICATION Facebook",
        tiers: [
          {
            key: "standard",
            label: "Aléatoires",
            pricePer1000Xof: 2000,
            /* PAS D'OFFRE ACCKIT — volontaire. Les commentaires Facebook y
               sont écrits par de vraies personnes et coûtent 54 375 F/1000,
               soit 27 fois notre prix de vente. Aucun ajustement de prix ne
               rend ça vendable au Bénin : le service disparaît donc de la
               boutique tant qu'AccKit est le fournisseur actif. */
            peakerr: { serviceId: 33700, min: 50, max: 100000, costPer1000Xof: 930, eta: "0-1h", refill: "Non" },
          },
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
          {
            key: "standard",
            label: "Rapide · canal ou groupe",
            pricePer1000Xof: 1600,
            acckit: { serviceId: 10433, min: 500, max: 500000, costPer1000Xof: 236, eta: "0-1h", refill: "Non" },
            peakerr: { serviceId: 31029, min: 500, max: 500000, costPer1000Xof: 190, eta: "0-1h", refill: "30 jours" },
          },
        ],
      },
      {
        key: "vues",
        label: "Vues de post",
        linkHint: "Lien du POST Telegram",
        tiers: [
          {
            key: "standard",
            label: "Standard",
            pricePer1000Xof: 100,
            acckit: { serviceId: 7395, min: 1000, max: 500000, costPer1000Xof: 2, eta: "0-1h", refill: "Non" },
            peakerr: { serviceId: 15974, min: 1000, max: 500000, costPer1000Xof: 3, eta: "0-1h", refill: "Non" },
          },
        ],
      },
      {
        key: "reactions",
        label: "Réactions",
        linkHint: "Lien du POST Telegram",
        tiers: [
          {
            key: "standard",
            label: "Positives (👍🤩🎉🔥❤️) + vues",
            pricePer1000Xof: 300,
            acckit: { serviceId: 7256, min: 100, max: 100000, costPer1000Xof: 53, eta: "0-1h", refill: "Non" },
            peakerr: { serviceId: 15396, min: 100, max: 100000, costPer1000Xof: 60, eta: "Instantané", refill: "Non" },
          },
        ],
      },
      {
        key: "partages",
        label: "Partages de post",
        linkHint: "Lien du POST Telegram",
        tiers: [
          {
            key: "standard",
            label: "Réels",
            pricePer1000Xof: 200,
            /* PAS D'OFFRE ACCKIT — volontaire. AccKit n'a AUCUN service de
               partage Telegram commandable : sa seule entrée « Shares/Votes »
               est de type « Poll » (votes de sondage), pas un partage, et les
               types autres que « Default » ne sont pas commandables par API. */
            peakerr: { serviceId: 16052, min: 100, max: 100000, costPer1000Xof: 10, eta: "0-1h", refill: "Non" },
          },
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
          {
            key: "standard",
            label: "Progressif",
            pricePer1000Xof: 2000,
            // Max 20 000 (plafond du service) et ~100 abonnés/jour : pour
            // 1 000 abonnés il faut compter une dizaine de jours. L'ETA le dit,
            // sinon le client croit à une panne et demande un remboursement.
            acckit: { serviceId: 9186, min: 100, max: 20000, costPer1000Xof: 777, eta: "0-3h puis ~100/jour", refill: "Non" },
            peakerr: { serviceId: 22464, min: 100, max: 100000, costPer1000Xof: 20, eta: "0-6h", refill: "Non" },
          },
        ],
      },
      {
        key: "vues",
        label: "Vues",
        linkHint: "Lien de la VIDÉO YouTube",
        tiers: [
          {
            key: "standard",
            label: "Standard · rechargeable",
            pricePer1000Xof: 1500,
            acckit: { serviceId: 10477, min: 500, max: 500000, costPer1000Xof: 901, eta: "0-1h", refill: "Sur demande" },
            peakerr: { serviceId: 30204, min: 500, max: 500000, costPer1000Xof: 510, eta: "0-1h", refill: "Non" },
          },
        ],
      },
      {
        key: "likes",
        label: "J'aime",
        linkHint: "Lien de la VIDÉO YouTube",
        tiers: [
          {
            key: "standard",
            label: "Instantané · rechargeable",
            pricePer1000Xof: 1500,
            acckit: { serviceId: 7975, min: 100, max: 100000, costPer1000Xof: 466, eta: "Instantané", refill: "Sur demande" },
            peakerr: { serviceId: 32112, min: 100, max: 100000, costPer1000Xof: 550, eta: "0-1h", refill: "30 jours" },
          },
        ],
      },
      {
        key: "commentaires",
        label: "Commentaires",
        linkHint: "Lien de la VIDÉO YouTube",
        tiers: [
          {
            key: "standard",
            label: "Générés automatiquement",
            pricePer1000Xof: 8100,
            acckit: { serviceId: 10232, min: 50, max: 10000, costPer1000Xof: 5438, eta: "0-2h", refill: "Non" },
            peakerr: { serviceId: 32839, min: 50, max: 100000, costPer1000Xof: 1370, eta: "0-1h", refill: "Non" },
          },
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
          {
            key: "standard",
            label: "Monde 🌎",
            pricePer1000Xof: 2400,
            /* WhatsApp coûte BEAUCOUP plus cher chez AccKit : 7 768 F/1000
               contre 180 F chez Peakerr, soit 43 fois plus. Au prix commun de
               2 400 F, chaque millier vendu perdrait 5 368 F. D'où un prix
               spécifique — et un plafond à 10 000, limite du service. */
            acckit: { serviceId: 9278, min: 100, max: 10000, costPer1000Xof: 7768, pricePer1000Xof: 9900, eta: "0-1h", refill: "Non" },
            peakerr: { serviceId: 33597, min: 100, max: 20000, costPer1000Xof: 180, eta: "0-6h", refill: "Non" },
          },
        ],
      },
      {
        key: "reactions",
        label: "Réactions",
        linkHint: "Lien du POST WhatsApp",
        tiers: [
          {
            key: "standard",
            label: "Emoji aléatoire (👍 ❤️ 🔥 🎉 😁)",
            pricePer1000Xof: 300,
            // Même histoire : 3 107 F/1000 chez AccKit contre 40 F chez Peakerr.
            acckit: { serviceId: 9290, min: 100, max: 1000, costPer1000Xof: 3107, pricePer1000Xof: 4000, eta: "0-1h", refill: "Non" },
            peakerr: { serviceId: 33599, min: 100, max: 20000, costPer1000Xof: 40, eta: "0-6h", refill: "Non" },
          },
        ],
      },
    ],
  },
];

/** L'offre d'un fournisseur pour un palier, ou `null` s'il ne le sert pas. */
export function offerFor(
  tier: BoostCatalogTier,
  provider: BoostProviderKey,
): BoostProviderOffer | null {
  const o = provider === "peakerr" ? tier.peakerr : tier.acckit;
  return o && o.serviceId > 0 ? o : null;
}

/** Aplatit un palier pour le fournisseur donné (prix de vente déjà arbitré). */
export function resolveTier(
  tier: BoostCatalogTier,
  provider: BoostProviderKey,
): BoostOrderableTier | null {
  const o = offerFor(tier, provider);
  if (!o) return null;
  return {
    key: tier.key,
    label: tier.label,
    min: o.min,
    max: o.max,
    pricePer1000Xof: o.pricePer1000Xof ?? tier.pricePer1000Xof,
    eta: o.eta,
    refill: o.refill,
    serviceId: o.serviceId,
    costPer1000Xof: o.costPer1000Xof,
  };
}

/** Retire de la version publique tout ce qui ne doit pas quitter le serveur. */
function publicTier(t: BoostOrderableTier): BoostTier {
  const { serviceId: _id, costPer1000Xof: _cost, ...rest } = t;
  void _id;
  void _cost;
  return rest;
}

/**
 * Catalogue prêt à être envoyé au navigateur pour le fournisseur donné.
 * Les services et réseaux vides (aucun palier servi) sont retirés.
 */
export function resolveCatalog(provider: BoostProviderKey): BoostNetwork[] {
  return BOOST_CATALOG.map((n) => ({
    key: n.key,
    label: n.label,
    icon: n.icon,
    services: n.services
      .map((s) => ({
        key: s.key,
        label: s.label,
        linkHint: s.linkHint,
        paused: s.paused,
        tiers: s.tiers
          .map((t) => resolveTier(t, provider))
          .filter((t): t is BoostOrderableTier => t !== null)
          .map(publicTier),
      }))
      .filter((s) => s.tiers.length > 0),
  })).filter((n) => n.services.length > 0);
}

/** Retrouve un palier précis, résolu pour le fournisseur donné. */
export function findTier(
  provider: BoostProviderKey,
  network: string,
  service: string,
  tier: string,
): {
  network: BoostCatalogNetwork;
  service: BoostCatalogService;
  tier: BoostOrderableTier;
} | null {
  const n = BOOST_CATALOG.find((x) => x.key === network);
  const s = n?.services.find((x) => x.key === service);
  const t = s?.tiers.find((x) => x.key === tier);
  if (!n || !s || !t) return null;
  const resolved = resolveTier(t, provider);
  if (!resolved) return null;
  return { network: n, service: s, tier: resolved };
}

/**
 * Bénéfice minimum GARANTI par commande, en F CFA. Mis à 0 le 2026-12-24 : on
 * facture un prix 100 % PROPORTIONNEL (comme ExoBooster), sans plancher qui
 * gonflait les petites commandes (100 abonnés FB = 160 F, plus 2 025 F).
 * Le garde-fou contre la vente à perte vit désormais dans `placeBoostOrder`,
 * qui refuse toute commande dont le prix ne couvre pas le coût fournisseur.
 */
export const MIN_PROFIT_XOF = 0;

/**
 * Prix de vente en F CFA pour une quantité (arrondi au multiple de 5).
 * Volontairement sans le coût fournisseur : cette fonction tourne AUSSI dans
 * le navigateur (aperçu du prix pendant la saisie), et nos coûts d'achat n'ont
 * rien à faire dans le HTML.
 */
export function boostPriceXof(
  tier: { pricePer1000Xof: number },
  quantity: number,
): number {
  const price = (quantity / 1000) * tier.pricePer1000Xof + MIN_PROFIT_XOF;
  return Math.max(5, Math.ceil(price / 5) * 5);
}
