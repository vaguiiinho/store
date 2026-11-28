/**
 * Utilitarios puros de quantidade (sem React). Toda conta e feita em milesimos (inteiros)
 * para evitar erros de ponto flutuante (0.1 + 0.2). O servidor e a autoridade; aqui so exibimos.
 */
export const QUANTITY_STEP_FRACTION = 0.1;
export const DEFAULT_MAX_PER_ORDER = 10;

export function toMilli(quantity: number) {
  return Math.round(quantity * 1000);
}

export function fromMilli(milli: number) {
  return milli / 1000;
}

export function stepFor(allowsFraction: boolean) {
  return allowsFraction ? QUANTITY_STEP_FRACTION : 1;
}

/** Arredonda para 3 casas (ou inteiro) e limita a [0, max]. */
export function clampQuantity(quantity: number, max: number, allowsFraction: boolean) {
  if (!Number.isFinite(quantity)) return 0;
  const maxMilli = allowsFraction ? toMilli(max) : Math.floor(max) * 1000;
  let milli = toMilli(quantity);
  if (!allowsFraction) milli = Math.round(milli / 1000) * 1000;
  return fromMilli(Math.max(0, Math.min(milli, maxMilli)));
}

/** Soma `direction` passos (em milli) a quantidade e aplica o clamp. */
export function stepQuantity(quantity: number, direction: 1 | -1, max: number, allowsFraction: boolean) {
  return clampQuantity(fromMilli(toMilli(quantity) + direction * toMilli(stepFor(allowsFraction))), max, allowsFraction);
}

/** Total da linha: roundHalfUp(priceCents * milli / 1000), igual ao dominio da API. */
export function lineTotalCents(priceCents: number, quantity: number) {
  return Math.floor((priceCents * toMilli(quantity) + 500) / 1000);
}

const quantityFormatter = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });

export function formatQuantity(quantity: number, abbreviation?: string | null) {
  const text = quantityFormatter.format(quantity);
  return abbreviation ? `${text} ${abbreviation}` : text;
}

/** Aceita "0,5" ou "0.5". Devolve null se invalido, <= 0 ou com mais de 3 casas. */
export function parseQuantityInput(raw: string): number | null {
  const text = raw.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,3})?$/.test(text)) return null;
  const value = Number(text);
  return value > 0 ? value : null;
}
