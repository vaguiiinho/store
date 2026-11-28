"use client";

import { useId, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { adjustAdminProductStockAction } from "../app/actions/storefront-actions";
import { formatQuantity, fromMilli, parseQuantityInput, toMilli } from "../lib/quantity";

const MAX_ADJUST = 10000;

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--background)]";
const fieldClass = `w-full rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface-strong)] px-4 py-3 text-sm ${focusRing}`;

export type StockEntryProduct = {
  id: string;
  name: string;
  category: string;
  active: boolean;
  available: number;
  unit: { abbreviation: string; name: string; allowsFraction: boolean };
};

type Movement = "in" | "out";
type LogEntry = { key: number; productName: string; text: string };

/**
 * Lancamento de entrada (ou saida para correcao) de estoque por produto.
 * A API (AdminOnly) valida o ajuste e o dominio impede estoque negativo; aqui so pre-validamos.
 */
export function AdminStockEntryForm({ products, initialProductId }: { products: StockEntryProduct[]; initialProductId?: string }) {
  const router = useRouter();
  const ids = useId();
  const [productId, setProductId] = useState(initialProductId ?? "");
  const [quantity, setQuantity] = useState("");
  const [movement, setMovement] = useState<Movement>("in");
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [pending, startTransition] = useTransition();

  const product = products.find((item) => item.id === productId) ?? null;
  const categories = [...new Set(products.map((item) => item.category))].sort((a, b) => a.localeCompare(b, "pt-BR"));

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!product) {
      setMessage({ text: "Selecione um produto.", error: true });
      return;
    }
    const { allowsFraction, abbreviation } = product.unit;
    const amount = parseQuantityInput(quantity);
    if (amount === null || (!allowsFraction && !Number.isInteger(amount)) || amount > MAX_ADJUST) {
      setMessage({
        text: allowsFraction
          ? `Informe uma quantidade maior que zero, com até 3 casas decimais, até ${MAX_ADJUST}.`
          : `Informe um número inteiro entre 1 e ${MAX_ADJUST}.`,
        error: true
      });
      return;
    }
    if (movement === "out" && toMilli(amount) > toMilli(product.available)) {
      setMessage({ text: `Só há ${formatQuantity(product.available, abbreviation)} disponível para saída.`, error: true });
      return;
    }
    const direction = movement === "in" ? 1 : -1;
    startTransition(async () => {
      const result = await adjustAdminProductStockAction(product.id, fromMilli(direction * toMilli(amount)));
      if (!result.ok) {
        setMessage({ text: result.message, error: true });
        return;
      }
      const text = `${movement === "in" ? "Entrada" : "Saída"} de ${formatQuantity(amount, abbreviation)} registrada em ${product.name}.`;
      setMessage({ text, error: false });
      setLog((current) => [{ key: Date.now(), productName: product.name, text: `${direction === 1 ? "+" : "−"}${formatQuantity(amount, abbreviation)}` }, ...current].slice(0, 10));
      setQuantity("");
      router.refresh();
    });
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <form onSubmit={onSubmit} className="surface space-y-5 rounded-[24px] p-5" aria-labelledby={`${ids}-title`} noValidate>
        <h2 id={`${ids}-title`} className="text-lg font-semibold">Lançar movimento</h2>

        <fieldset>
          <legend className="mb-2 text-sm font-semibold">Tipo</legend>
          <div className="inline-flex rounded-full border border-[color:var(--border)] p-1">
            {(["in", "out"] as const).map((value) => (
              <label
                key={value}
                className={`cursor-pointer rounded-full px-4 py-2 text-sm font-semibold transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[color:var(--accent)] ${
                  movement === value ? "bg-[#1d1712] text-white" : "text-muted hover:text-[color:var(--foreground)]"
                }`}
              >
                <input type="radio" name="movement" value={value} checked={movement === value} onChange={() => setMovement(value)} className="sr-only" />
                {value === "in" ? "Entrada" : "Saída (correção)"}
              </label>
            ))}
          </div>
        </fieldset>

        <div>
          <label htmlFor={`${ids}-product`} className="mb-2 block text-sm font-semibold">Produto</label>
          <select id={`${ids}-product`} value={productId} onChange={(event) => setProductId(event.target.value)} disabled={pending} className={fieldClass} required>
            <option value="">Selecione…</option>
            {categories.map((category) => (
              <optgroup key={category} label={category}>
                {products
                  .filter((item) => item.category === category)
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                      {item.active ? "" : " (inativo)"}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
          {product ? (
            <p className="mt-2 text-sm text-muted">
              Disponível agora: <strong className="tabular-nums text-[color:var(--foreground)]">{formatQuantity(product.available, product.unit.abbreviation)}</strong>
            </p>
          ) : null}
        </div>

        <div>
          <label htmlFor={`${ids}-qty`} className="mb-2 block text-sm font-semibold">Quantidade</label>
          <div className="flex items-center gap-3">
            <input
              id={`${ids}-qty`}
              type="text"
              inputMode={product?.unit.allowsFraction ? "decimal" : "numeric"}
              autoComplete="off"
              placeholder={product?.unit.allowsFraction ? "Ex.: 2,5" : "Ex.: 10"}
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
              disabled={pending}
              aria-describedby={`${ids}-qty-hint`}
              className={`${fieldClass} max-w-[200px] tabular-nums`}
            />
            {product ? <abbr title={product.unit.name} className="text-sm text-muted no-underline">{product.unit.abbreviation}</abbr> : null}
          </div>
          <p id={`${ids}-qty-hint`} className="mt-2 text-xs text-muted">
            {product?.unit.allowsFraction ? "Aceita até 3 casas decimais." : "Somente números inteiros."} Máximo de {MAX_ADJUST} por lançamento.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={pending} className={`rounded-full bg-[#1d1712] px-5 py-3 text-sm font-semibold text-white disabled:opacity-60 ${focusRing}`}>
            {pending ? "Registrando…" : movement === "in" ? "Registrar entrada" : "Registrar saída"}
          </button>
          <p role="status" className={`text-sm ${message?.error ? "text-[color:var(--danger)]" : "text-muted"}`}>
            {message?.text ?? ""}
          </p>
        </div>
      </form>

      <section className="surface rounded-[24px] p-5" aria-labelledby={`${ids}-log`}>
        <h2 id={`${ids}-log`} className="text-lg font-semibold">Lançamentos desta sessão</h2>
        {log.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Nenhum lançamento ainda.</p>
        ) : (
          <ul className="mt-3 divide-y divide-[color:var(--border)]">
            {log.map((entry) => (
              <li key={entry.key} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="truncate">{entry.productName}</span>
                <strong className="tabular-nums">{entry.text}</strong>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
