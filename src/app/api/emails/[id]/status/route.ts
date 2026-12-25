import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import {
  getEmailActivationForUser,
  refreshEmailActivation,
} from "@/lib/emails";

export const runtime = "nodejs";

/** Polling : interroge HeroSMS pour savoir si le mail de vérification est arrivé. */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user)
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const { id } = await params;

  const row = await getEmailActivationForUser(user.id, id);
  if (!row) {
    return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  }

  const fresh = await refreshEmailActivation(row);

  return NextResponse.json({
    status: fresh.status, // WAITING | RECEIVED | CANCELLED
    address: fresh.address,
    code: fresh.code,
    message: fresh.message,
  });
}
