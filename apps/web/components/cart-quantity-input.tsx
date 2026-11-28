"use client";

import { useEffect, useId, useRef, useState } from "react";
import { clampQuantity, formatQuantity, parseQuantityInput, stepFor } from "../lib/quantity";

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--background)]";

type Props = {
  name: string;
  quantity: number;
  abbreviation: string;
  allowsFraction: boolean;
  maxPerOrder: number;
  onCommit: (quantity: number) => void;
};

/** Exibe a quantidade no formato pt-BR (virgula decimal), aceito de volta por parseQuantityInput. */
function toDraft(quantity: number) {
  return String(quantity).replace(".", ",");
}

/** Campo de quantidade acessivel. Confirma no blur/Enter; valor invalido volta ao atual. */
export function CartQuantityInput({ name, quantity, abbreviation, allowsFraction, maxPerOrder, onCommit }: Props) {
  const hintId = useId();
  const [draft, setDraft] = useState(toDraft(quantity));
  const [announcement, setAnnouncement] = useState("");
  const mounted = useRef(false);

  useEffect(() => {
    setDraft(toDraft(quantity));
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    // Anuncia mudancas feitas pelos botoes -/+ (o campo nao tem foco nesse caso).
    setAnnouncement(`${formatQuantity(quantity, abbreviation)} de ${name}`);
  }, [quantity, abbreviation, name]);

  function commit() {
    const parsed = parseQuantityInput(draft);
    if (parsed === null) {
      setDraft(toDraft(quantity));
      return;
    }
    const clamped = clampQuantity(parsed, maxPerOrder, allowsFraction);
    if (clamped <= 0) {
      setDraft(toDraft(quantity));
      return;
    }
    onCommit(clamped);
    // O efeito acima nao roda se o valor final for igual ao atual: reflete aqui.
    setDraft(toDraft(clamped));
  }

  return (
    <label className="flex items-center gap-1 text-sm">
      <span className="sr-only">{`Quantidade de ${name} em ${abbreviation}`}</span>
      <input
        // type="text": com type="number" o Chromium descarta a virgula ("0,5" virava "05" = 5 kg).
        type="text"
        inputMode={allowsFraction ? "decimal" : "numeric"}
        autoComplete="off"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          }
        }}
        aria-describedby={hintId}
        className={`w-20 rounded-full border border-[color:var(--border)] bg-[color:var(--surface-strong)] px-3 py-2 text-center font-semibold tabular-nums ${focusRing}`}
      />
      <span aria-hidden="true" className="text-muted">{abbreviation}</span>
      <span id={hintId} className="sr-only">
        {`Use ${allowsFraction ? `passos de ${toDraft(stepFor(true))}` : "números inteiros"}; máximo ${formatQuantity(maxPerOrder, abbreviation)}.`}
      </span>
      <span aria-live="polite" className="sr-only">{announcement}</span>
    </label>
  );
}
