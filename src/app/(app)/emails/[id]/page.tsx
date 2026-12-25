import { BackLink } from "@/components/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import {
  getEmailActivationForUser,
  refreshEmailActivation,
} from "@/lib/emails";
import { formatXof } from "@/lib/pricing";
import { EmailLive } from "./email-live";
import { CancelEmailButton } from "./cancel-email-button";

export const metadata: Metadata = { title: "Adresse e-mail" };

export default async function EmailDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireUser();
  const row = await getEmailActivationForUser(user.id, id);
  if (!row) notFound();

  // Première lecture à jour : si le mail est déjà arrivé, on l'affiche d'emblée.
  const fresh = await refreshEmailActivation(row);

  return (
    <div className="space-y-5">
      <div>
        <BackLink href="/emails" label="Adresses e-mail" />
        <h1 className="mt-1 flex flex-wrap items-center gap-2.5 text-2xl font-bold">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="m3 7 9 6 9-6" />
            </svg>
          </span>
          Adresse e-mail · {fresh.site}
        </h1>
        <p className="mt-1 text-sm text-muted">
          Payé {formatXof(fresh.priceXof)} · le mail de vérification de{" "}
          {fresh.site} arrivera ici.
        </p>
      </div>

      <EmailLive
        id={fresh.id}
        initial={{
          status: fresh.status,
          address: fresh.address,
          code: fresh.code,
          message: fresh.message,
        }}
      />

      {fresh.status === "WAITING" && <CancelEmailButton id={fresh.id} />}
    </div>
  );
}
