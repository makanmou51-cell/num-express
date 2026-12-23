import { NextResponse } from "next/server";
import { saspayProvider, SaspayUnavailableError } from "@/lib/payments/saspay";

export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * Webhook SasPay (facultatif). Le crédit des recharges SasPay se fait par
 * RÉCONCILIATION (polling du statut de session au retour sur /wallet + cron),
 * car le payload webhook de SasPay ne porte pas l'id de session — impossible de
 * le relier à une recharge précise. Cette route ne sert donc qu'à accuser
 * réception proprement si un webhook est configuré côté SasPay (évite les
 * rejeux en 404).
 */
export async function POST(req: Request) {
  const rawBody = await req.text();
  try {
    await saspayProvider.parseWebhook(rawBody, req.headers);
  } catch (e) {
    if (e instanceof SaspayUnavailableError) {
      return NextResponse.json({ error: e.message }, { status: 503 });
    }
    // Signature invalide / payload illisible -> 400 (définitif).
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
