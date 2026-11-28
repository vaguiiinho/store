"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteAdminProductAction } from "../app/actions/storefront-actions";

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--background)]";

/** Exclusao de produto. Movimentacao de estoque fica em /admin/estoque/entrada. */
export function AdminProductDeleteControl({ productId, productName }: { productId: string; productName: string }) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function remove() {
    if (!window.confirm(`Excluir o produto "${productName}"?`)) return;
    startTransition(async () => {
      const result = await deleteAdminProductAction(productId);
      setMessage(result.ok ? "Produto excluído." : result.message ?? "Não foi possível concluir.");
      if (result.ok) router.refresh();
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" disabled={pending} onClick={remove} className={`rounded-full px-3 py-2 text-sm font-semibold text-[color:var(--danger)] disabled:opacity-60 ${focusRing}`}>
        Excluir
      </button>
      <span aria-live="polite" className="text-xs text-muted">{message ?? ""}</span>
    </div>
  );
}
