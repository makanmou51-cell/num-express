import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Card, BackLink } from "@/components/ui";
import { NameForm, PasswordForm, EmailVerify } from "./account-forms";

export const metadata: Metadata = { title: "Mon compte" };

/** Section encadrée : titre + courte description + contenu. */
function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="p-4 sm:p-5">
      <h2 className="font-semibold">{title}</h2>
      {description && (
        <p className="mt-0.5 text-sm text-muted">{description}</p>
      )}
      <div className="mt-4">{children}</div>
    </Card>
  );
}

export default async function ComptePage() {
  const user = await requireUser();

  // createdAt n'est pas porté par CurrentUser : petite lecture dédiée pour
  // afficher « Membre depuis ».
  const row = await prisma.user.findUnique({
    where: { id: user.id },
    select: { createdAt: true },
  });
  const memberSince = row
    ? new Intl.DateTimeFormat("fr-FR", {
        month: "long",
        year: "numeric",
      }).format(row.createdAt)
    : null;

  const verified = Boolean(user.emailVerifiedAt);

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <BackLink href="/plus" label="Plus" />

      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Mon compte</h1>
        {memberSince && (
          <p className="mt-1 text-sm text-muted">Membre depuis {memberSince}</p>
        )}
      </div>

      {/* Profil : nom affiché */}
      <Section title="Profil" description="Le nom affiché dans votre espace.">
        <NameForm initialName={user.name ?? ""} />
      </Section>

      {/* E-mail : lecture seule + état de vérification */}
      <Section
        title="Adresse e-mail"
        description="Sert à vous connecter et à recevoir les liens importants."
      >
        <p className="mb-3 break-all rounded-lg border border-border bg-gray-50 px-3 py-2.5 text-sm font-medium">
          {user.email}
        </p>
        <EmailVerify email={user.email} verified={verified} />
      </Section>

      {/* Sécurité : changement de mot de passe */}
      <Section
        title="Mot de passe"
        description="Changez-le régulièrement. Vos autres appareils seront déconnectés."
      >
        <PasswordForm />
      </Section>
    </div>
  );
}
