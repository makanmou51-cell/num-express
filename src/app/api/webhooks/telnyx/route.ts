import { createPublicKey, verify as verifySignature } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";

/**
 * Webhook Telnyx — la SEULE porte par laquelle le texte d'un SMS arrive.
 *
 * Telnyx n'expose aucune API de relecture des SMS entrants : `/messages`,
 * `/messaging/messages` et `/reports/mdrs` répondent 404. Seul
 * `/detail_records?filter[record_type]=messaging` répond — et il donne
 * l'expéditeur, le destinataire, le coût et l'horodatage, mais jamais le
 * contenu. Autrement dit : un SMS reçu hors webhook est un SMS dont le texte
 * est perdu pour toujours. D'où le stockage immédiat en base, avant tout
 * traitement.
 *
 * Contrairement au webhook HeroSMS, il n'y a ici AUCUN moyen de vérifier un
 * code auprès du fournisseur après coup. La signature est donc la seule
 * sécurité — et elle doit être vérifiée pour de bon, pas en façade.
 *
 * ATTENTION, la politique de réessai de Telnyx est BEAUCOUP moins clémente
 * que celle de HeroSMS (7 tentatives sur 3 minutes) : en cas de réponse non
 * 2xx, ils rejouent UNE fois, immédiatement, sans délai — puis abandonnent
 * définitivement. Deux erreurs en deux secondes et le texte est perdu pour
 * de bon. D'où l'ordre des opérations ci-dessous : vérifier, écrire en base,
 * et seulement ensuite s'occuper du reste. Leur délai d'attente est par
 * ailleurs de 10 secondes.
 */

/* Fenêtre d'acceptation de l'horodatage. Une signature Telnyx reste
   mathématiquement valable pour l'éternité : sans cette borne, un appel
   intercepté pourrait être REJOUÉ des mois plus tard, à l'identique. Cinq
   minutes est la valeur que Telnyx recommande lui-même, et elle laisse la
   marge nécessaire à une horloge légèrement décalée. */
const TOLERANCE_HORODATAGE_S = 5 * 60;

/* Borne de sanité sur la taille du corps. Elle ne protège PAS la mémoire —
   Vercel a déjà plafonné la requête bien avant nous, et le corps est de toute
   façon déjà lu quand on arrive ici. Ce qu'elle évite, c'est de faire
   travailler la cryptographie puis la base sur une charge aberrante. Un SMS,
   même concaténé, tient dans quelques kilo-octets ; 64 ko laissent dix fois
   la marge. */
const TAILLE_MAX_CORPS = 64 * 1024;

/* Une clé Ed25519 brute fait 32 octets, mais `createPublicKey` n'accepte que
   du DER ou du PEM. Ces 12 octets sont l'en-tête DER SPKI qui déclare
   « clé publique Ed25519, 32 octets » ; on les préfixe à la clé brute pour
   obtenir un DER valide. Rien de secret là-dedans : c'est une constante de
   format, identique pour toutes les clés Ed25519 du monde. */
const DER_ED25519 = Buffer.from("302a300506032b6570032100", "hex");

/** Clé de signature Telnyx, au format attendu par Node. */
function clePublique() {
  const brute = Buffer.from(env.telnyx.publicKey, "base64");
  if (brute.length !== 32) {
    throw new Error(`clé Telnyx invalide : ${brute.length} octets au lieu de 32`);
  }
  return createPublicKey({
    key: Buffer.concat([DER_ED25519, brute]),
    format: "der",
    type: "spki",
  });
}

/**
 * Vérifie la signature Ed25519 d'un appel Telnyx.
 *
 * Telnyx signe la chaîne `horodatage|corps` — le corps EXACTEMENT tel
 * qu'envoyé, d'où la lecture en texte brut plutôt qu'un `req.json()` : passer
 * par un aller-retour JSON réordonnerait les clés et invaliderait la
 * signature.
 */
function signatureValide(
  signatureB64: string,
  horodatage: string,
  corps: string,
): boolean {
  try {
    const signature = Buffer.from(signatureB64, "base64");
    // Une signature Ed25519 fait exactement 64 octets. Un en-tête tronqué ou
    // fantaisiste est écarté ici, avant d'atteindre la vérification.
    if (signature.length !== 64) return false;
    return verifySignature(
      null,
      Buffer.from(`${horodatage}|${corps}`, "utf8"),
      clePublique(),
      signature,
    );
  } catch {
    return false;
  }
}

/* Témoin de diagnostic, même principe que pour HeroSMS : l'URL du webhook se
   règle dans le profil de messagerie Telnyx, et rien ne prouve de l'extérieur
   qu'elle est bien enregistrée — sauf un appel constaté. Succès et refus sont
   tracés SÉPARÉMENT : avec une seule clé, le moindre scanner effacerait la
   preuve qu'un vrai appel est déjà passé. */
const CLE_SUCCES = "telnyx_webhook_dernier_succes";
const CLE_REFUS = "telnyx_webhook_dernier_refus";

async function tracer(cle: string, etat: string) {
  const value = `${new Date().toISOString()} · ${etat}`;
  await prisma.setting
    .upsert({
      where: { key: cle },
      create: { key: cle, value },
      update: { value },
    })
    .catch(() => {
      /* le témoin ne doit jamais faire échouer un webhook */
    });
}

type CorpsTelnyx = {
  data?: {
    event_type?: string;
    payload?: {
      id?: string;
      direction?: string;
      text?: string | null;
      received_at?: string;
      from?: { phone_number?: string };
      to?: Array<{ phone_number?: string }>;
    };
  };
};

export async function POST(req: Request) {
  const signature = req.headers.get("telnyx-signature-ed25519");
  const horodatage = req.headers.get("telnyx-timestamp");
  if (!signature || !horodatage) {
    return NextResponse.json({ error: "signature absente" }, { status: 401 });
  }

  /* Horodatage vérifié AVANT la signature : c'est le contrôle le moins cher
     des deux, et il écarte un rejeu sans dépenser de cryptographie. */
  const ts = Number(horodatage);
  if (!Number.isFinite(ts)) {
    return NextResponse.json({ error: "horodatage invalide" }, { status: 401 });
  }
  const ecart = Math.abs(Date.now() / 1000 - ts);
  if (ecart > TOLERANCE_HORODATAGE_S) {
    await tracer(CLE_REFUS, `horodatage hors fenêtre (${Math.round(ecart)} s)`);
    return NextResponse.json({ error: "horodatage périmé" }, { status: 401 });
  }

  const corps = await req.text();
  if (corps.length > TAILLE_MAX_CORPS) {
    return NextResponse.json({ error: "corps trop volumineux" }, { status: 413 });
  }

  if (!signatureValide(signature, horodatage, corps)) {
    /* 401 volontaire : une signature fausse signifie que l'appel ne vient pas
       de Telnyx, et un refus d'authentification doit se voir comme tel — dans
       les journaux comme dans Sentry. Un 200 le noierait dans le trafic
       normal. Telnyx, lui, ne sera jamais concerné par cette branche : sa
       signature est valide par construction. */
    console.warn("[webhook telnyx] signature refusée");
    await tracer(CLE_REFUS, "signature refusée");
    return NextResponse.json({ error: "signature refusée" }, { status: 401 });
  }

  /* À partir d'ici l'appel est authentifié : tout ce qui suit répond 200, même
     en cas de rejet métier. Rejouer un événement qu'on a délibérément ignoré
     ne le rendra pas acceptable, et une erreur gaspillerait l'unique réessai
     dont on dispose. */
  let body: CorpsTelnyx;
  try {
    body = JSON.parse(corps) as CorpsTelnyx;
  } catch {
    await tracer(CLE_SUCCES, "appel signé mais JSON illisible");
    return NextResponse.json({ ok: true, ignored: "json" });
  }

  const evenement = body.data?.event_type ?? "";
  const p = body.data?.payload;

  /* Le même profil de messagerie émet aussi `message.sent` et
     `message.finalized` pour les envois. On ne garde que la réception. */
  if (evenement !== "message.received") {
    await tracer(CLE_SUCCES, `événement « ${evenement || "?"} » ignoré`);
    return NextResponse.json({ ok: true, ignored: "événement" });
  }

  const providerMessageId = String(p?.id ?? "").trim();
  if (!providerMessageId) {
    await tracer(CLE_SUCCES, "message.received sans identifiant");
    return NextResponse.json({ ok: true, ignored: "sans id" });
  }

  /* `to` est un TABLEAU même pour un SMS entrant (Telnyx partage le format
     avec les envois groupés). Sur une réception il ne contient qu'une entrée :
     notre propre numéro. */
  const toNumber = String(p?.to?.[0]?.phone_number ?? "").trim();
  const fromNumber = String(p?.from?.phone_number ?? "").trim();
  const text = p?.text ?? "";

  /* Horodatage de Telnyx plutôt que celui du serveur : en cas de réessai
     différé, c'est l'heure d'ARRIVÉE du SMS qui compte pour le client, pas
     celle où notre fonction s'est réveillée. */
  const brut = p?.received_at ? new Date(p.received_at) : null;
  const receivedAt =
    brut && !Number.isNaN(brut.getTime()) ? brut : new Date(ts * 1000);

  /* `createMany` + `skipDuplicates` plutôt qu'un `create` : Telnyx prévient
     que les doublons et les arrivées dans le désordre sont possibles, et le
     réessai renvoie le MÊME identifiant de message. Une contrainte d'unicité
     violée ferait remonter une 500 — soit, ici, un SMS perdu. Avec
     `skipDuplicates`, un doublon ne fait simplement rien.
     On déduplique sur l'identifiant du MESSAGE (`payload.id`) et non sur
     celui de l'événement (`data.id`) que Telnyx suggère : c'est plus strict,
     et c'est le texte qu'on ne veut pas voir en double. */
  const ecrit = await prisma.telnyxMessage.createMany({
    data: [{ providerMessageId, toNumber, fromNumber, text, receivedAt }],
    skipDuplicates: true,
  });

  if (ecrit.count === 0) {
    return NextResponse.json({ ok: true, ignored: "déjà reçu" });
  }

  /* Le texte n'est PAS recopié dans le témoin : il peut contenir un code de
     vérification, et `Setting` est lisible depuis le tableau de bord. */
  await tracer(
    CLE_SUCCES,
    `SMS REÇU sur ${toNumber || "?"} · ${text.length} caractères`,
  );

  return NextResponse.json({ ok: true });
}
