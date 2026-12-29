import "server-only";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { applyWalletTx } from "@/lib/wallet";
import { sendMail, broadcastTemplate } from "@/lib/mailer";
import { smm, boostProviderInfo } from "@/lib/boost/provider";
import { acckit } from "@/lib/acckit/client";

export interface AdminStats {
  users: number;
  activations: number;
  grossSales: number; // total dépensé en achats (F CFA)
  liabilities: number; // somme des soldes utilisateurs (dette)
  topups: number; // encaissé pour de vrai (hors crédits manuels)
  manualCredits: number; // crédité à la main par l'admin
  commissions: number; // total des commissions versées
}

export async function getAdminStats(): Promise<AdminStats> {
  const [
    users,
    activations,
    purchaseAgg,
    balanceAgg,
    topupAgg,
    manualAgg,
    commissionAgg,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.activation.count(),
    prisma.transaction.aggregate({
      where: { type: "PURCHASE" },
      _sum: { amount: true },
    }),
    prisma.user.aggregate({ _sum: { balance: true } }),
    /* « Argent réellement encaissé » doit exclure ce que l'admin crédite
         lui-même (dédommagements, cadeaux) : sinon le chiffre d'affaires
         affiché grossit à chaque geste commercial, sans qu'un franc soit
         entré. Les crédits manuels sont comptés à part, pas cachés. */
    prisma.transaction.aggregate({
      where: {
        type: "TOPUP",
        status: "COMPLETED",
        provider: { not: "MANUAL" },
      },
      _sum: { amount: true },
    }),
    prisma.transaction.aggregate({
      where: { type: "TOPUP", status: "COMPLETED", provider: "MANUAL" },
      _sum: { amount: true },
    }),
    prisma.transaction.aggregate({
      where: { type: "REFERRAL" },
      _sum: { amount: true },
    }),
  ]);

  return {
    users,
    activations,
    grossSales: Math.abs(purchaseAgg._sum.amount ?? 0),
    liabilities: balanceAgg._sum.balance ?? 0,
    topups: topupAgg._sum.amount ?? 0,
    manualCredits: manualAgg._sum.amount ?? 0,
    commissions: commissionAgg._sum.amount ?? 0,
  };
}

export interface SalesPoint {
  at: string; // ISO
  amount: number; // F CFA
}

/**
 * Recharges VALIDÉES (le vrai chiffre d'affaires encaissé) sur la période, en
 * points bruts. Le client les regroupe par jour / semaine / mois.
 */
export async function getSalesData(
  days = 400,
): Promise<{ topups: SalesPoint[] }> {
  const since = new Date(Date.now() - days * 86_400_000);
  const topups = await prisma.transaction.findMany({
    where: { type: "TOPUP", status: "COMPLETED", createdAt: { gte: since } },
    select: { amount: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  return {
    topups: topups.map((t) => ({
      at: t.createdAt.toISOString(),
      amount: t.amount,
    })),
  };
}

/** Nombre total de destinataires potentiels d'une diffusion e-mail. */
export async function countRecipients(): Promise<number> {
  return prisma.user.count();
}

export async function listUsers(query?: string, take = 50) {
  return prisma.user.findMany({
    where: query
      ? {
          OR: [
            { email: { contains: query } },
            { name: { contains: query } },
            { referralCode: { contains: query.toUpperCase() } },
          ],
        }
      : undefined,
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      balance: true,
      emailVerifiedAt: true,
      createdAt: true,
      _count: { select: { activations: true, referrals: true } },
    },
    orderBy: { createdAt: "desc" },
    take,
  });
}

export async function getUserDetail(id: string) {
  const user = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      balance: true,
      emailVerifiedAt: true,
      referralCode: true,
      createdAt: true,
      referredBy: { select: { email: true, referralCode: true } },
      _count: { select: { activations: true, referrals: true } },
    },
  });
  if (!user) return null;

  const [transactions, activations, rentals, emailActivations] =
    await Promise.all([
      prisma.transaction.findMany({
        where: { userId: id },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
      prisma.activation.findMany({
        where: { userId: id },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
      prisma.rental.findMany({
        where: { userId: id },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
      prisma.emailActivation.findMany({
        where: { userId: id },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
    ]);

  return { user, transactions, activations, rentals, emailActivations };
}

/**
 * Crédite/débite manuellement le solde d'un utilisateur (action admin).
 *
 * Un crédit manuel ferme aussi les recharges encore EN ATTENTE du même
 * client — sans quoi le client serait crédité deux fois.
 *
 * Le scénario est arrivé : un client n'arrive pas à payer, l'admin lui
 * crédite la somme à la main, mais la page de paiement du prestataire reste
 * ouverte 24 h. Si le client finit par payer, la réconciliation (qui tourne à
 * chaque visite de /wallet et par le cron, sur 48 h) crédite une seconde
 * fois. La somme part en double, et rien ne le signale.
 *
 * On ne ferme que les recharges ouvertes AVANT le geste de l'admin : c'est
 * l'épisode qu'il est en train de rattraper. Une recharge lancée après est
 * une nouvelle intention du client, on n'y touche pas.
 */
export async function manualAdjustBalance(
  userId: string,
  amount: number,
  reason: string,
): Promise<{ closedPending: number }> {
  await applyWalletTx({
    userId,
    type: amount >= 0 ? "TOPUP" : "ADJUSTMENT",
    amount,
    provider: "MANUAL",
    description: reason || "Ajustement administrateur",
    requireFunds: amount < 0, // empêche un solde négatif sur un débit
  });

  if (amount <= 0) return { closedPending: 0 };

  const depuis = new Date(Date.now() - 48 * 3600_000);
  const closed = await prisma.transaction.updateMany({
    where: {
      userId,
      type: "TOPUP",
      status: "PENDING",
      provider: { not: "MANUAL" },
      createdAt: { gte: depuis },
    },
    data: {
      status: "CANCELLED",
      description:
        "Remplacée par un crédit manuel de l'admin — fermée pour éviter un double crédit",
    },
  });
  return { closedPending: closed.count };
}

export async function setUserRole(userId: string, role: "USER" | "ADMIN") {
  return prisma.user.update({ where: { id: userId }, data: { role } });
}

/* Confirmation a la main : beaucoup de clients ne recoivent jamais l'e-mail
   de verification (quota d'envoi quotidien, dossier spam) et restent bloques
   « non verifies » alors qu'ils sont bien reels. L'admin confirme lui-meme
   depuis /admin/users au lieu d'ouvrir la base. */
export async function confirmUserEmail(userId: string) {
  return prisma.user.update({
    where: { id: userId },
    data: { emailVerifiedAt: new Date() },
  });
}

/** Statistiques Boost pour l'admin (CA, commandes, solde du panel actif). */
export async function getBoostAdminStats() {
  const provider = boostProviderInfo();
  const [total, revenue, byStatus, bal] = await Promise.all([
    prisma.boostOrder.count(),
    prisma.boostOrder.aggregate({
      _sum: { priceXof: true },
      where: { refunded: false },
    }),
    prisma.boostOrder.groupBy({ by: ["status"], _count: { _all: true } }),
    smm.balance().catch(() => null),
  ]);
  const counts: Record<string, number> = {};
  for (const g of byStatus) counts[g.status] = g._count._all;
  const inProgress =
    (counts.PENDING ?? 0) +
    (counts.PROCESSING ?? 0) +
    (counts.IN_PROGRESS ?? 0);
  const done = (counts.COMPLETED ?? 0) + (counts.PARTIAL ?? 0);
  return {
    total,
    revenueXof: revenue._sum.priceXof ?? 0,
    inProgress,
    done,
    /* Le solde arrive dans la devise du panel (USD chez Peakerr, VND chez
       AccKit) ET converti en F CFA : « 18 761 » ne dit rien, « 447 F CFA »
       dit tout de suite combien de commandes il reste. */
    providerBalance: bal, // { balance, currency, balanceXof } | null
    providerKey: provider.key,
    providerLabel: provider.label,
    providerTopupHint: provider.topupHint,
  };
}

/** Dernières commandes Boost (tous utilisateurs), pour l'admin. */
export async function listAllBoostOrders(take = 30) {
  return prisma.boostOrder.findMany({
    orderBy: { createdAt: "desc" },
    take,
    include: { user: { select: { email: true } } },
  });
}

/** Statistiques Comptes pour l'admin (CA, commandes, solde AccKit). */
export async function getAccountAdminStats() {
  const [total, revenue, byStatus, accBal] = await Promise.all([
    prisma.accountOrder.count(),
    prisma.accountOrder.aggregate({
      _sum: { priceXof: true },
      where: { refunded: false },
    }),
    prisma.accountOrder.groupBy({ by: ["status"], _count: { _all: true } }),
    acckit.balance().catch(() => null),
  ]);
  const counts: Record<string, number> = {};
  for (const g of byStatus) counts[g.status] = g._count._all;
  return {
    total,
    revenueXof: revenue._sum.priceXof ?? 0,
    delivered: counts.DELIVERED ?? 0,
    pending: (counts.PENDING ?? 0) + (counts.CHECK ?? 0),
    acckitBalance: accBal, // VND, null si AccKit injoignable
  };
}

/** Dernières commandes de comptes (tous clients), pour l'admin. */
export function listAllAccountOrders(take = 30) {
  return prisma.accountOrder.findMany({
    orderBy: { createdAt: "desc" },
    take,
    include: { user: { select: { email: true } } },
  });
}

/** Dernières RECHARGES validées (qui vient de charger son compte). */
export async function listRecentTopups(take = 15) {
  return prisma.transaction.findMany({
    where: { type: "TOPUP", status: "COMPLETED" },
    orderBy: { createdAt: "desc" },
    take,
    include: { user: { select: { email: true, name: true } } },
  });
}

/** Derniers ACHATS (numéros, boost, location) — qui vient d'acheter. */
export async function listRecentPurchases(take = 15) {
  return prisma.transaction.findMany({
    where: { type: "PURCHASE" },
    orderBy: { createdAt: "desc" },
    take,
    include: { user: { select: { email: true, name: true } } },
  });
}

/** Envoie un e-mail à UN client précis (action admin). `{nom}` -> prénom. */
export async function sendUserEmail(
  userId: string,
  subject: string,
  body: string,
): Promise<string> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, name: true },
  });
  if (!user) throw new Error("Utilisateur introuvable.");

  const prenom = user.name?.trim().split(/\s+/)[0] || "cher client";
  const subj = subject.replace(/\{nom\}/gi, prenom);
  const text = body.replace(/\{nom\}/gi, prenom);

  const replyTo = env.mail.replyTo || undefined;
  await sendMail({
    to: user.email,
    subject: subj,
    html: broadcastTemplate(subj, text),
    text,
    replyTo,
    headers: replyTo
      ? { "List-Unsubscribe": `<mailto:${replyTo}?subject=Desabonnement>` }
      : undefined,
  });
  return user.email;
}

/**
 * D'où viennent les inscrits, sur une fenêtre glissante.
 *
 * Pourquoi cette fonction existe : la campagne Facebook des 7-9 octobre a
 * livré 373 vues de page de destination pour 5,25 $, et les inscriptions sont
 * restées sous la moyenne. Impossible de le prouver à l'époque — rien
 * n'enregistrait la provenance. On ne pouvait que comparer des moyennes.
 * Désormais la question se répond, elle ne s'interprète plus.
 *
 * `source` est nul pour tous les comptes antérieurs au 10 octobre : c'est
 * normal, et c'est affiché comme « avant la mesure » plutôt que caché.
 */
export async function getSources(jours = 30): Promise<
  Array<{ source: string; inscrits: number; clients: number; encaisse: number }>
> {
  const depuis = new Date(Date.now() - jours * 86_400_000);
  const users = await prisma.user.findMany({
    where: { createdAt: { gte: depuis } },
    select: {
      source: true,
      transactions: {
        where: { type: "TOPUP", status: "COMPLETED" },
        select: { amount: true },
      },
    },
  });

  const parSource = new Map<string, { inscrits: number; clients: number; encaisse: number }>();
  for (const u of users) {
    const k = u.source ?? "avant la mesure";
    const e = parSource.get(k) ?? { inscrits: 0, clients: 0, encaisse: 0 };
    e.inscrits++;
    const paye = u.transactions.reduce((s, t) => s + t.amount, 0);
    if (paye > 0) {
      e.clients++;
      e.encaisse += paye;
    }
    parSource.set(k, e);
  }

  return [...parSource.entries()]
    .map(([source, e]) => ({ source, ...e }))
    .sort((a, b) => b.inscrits - a.inscrits);
}
