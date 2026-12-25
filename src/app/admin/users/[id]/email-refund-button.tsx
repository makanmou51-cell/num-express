"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { refundEmailAction } from "../../actions";

export function EmailRefundButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);

  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() => {
          setMsg(null);
          if (!confirm("Rembourser et clôturer cette adresse e-mail ?")) return;
          start(async () => {
            const r = await refundEmailAction(id);
            if (r.message) setMsg(r.message);
            if (r.ok) router.refresh();
            else if (!r.message) setMsg("Impossible.");
          });
        }}
      >
        {pending ? "…" : "Rembourser"}
      </Button>
      {msg && (
        <span className="max-w-[20rem] text-right text-xs text-amber-700">
          {msg}
        </span>
      )}
    </div>
  );
}
