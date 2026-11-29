import { DomainError } from "../../shared/domain/errors/domain-error";

/** Tempo padrao que um pedido nao pago segura o estoque antes de expirar. */
export const DEFAULT_RESERVATION_TTL_MINUTES = 30;
const MAX_RESERVATION_TTL_MINUTES = 7 * 24 * 60;

/** Valida o TTL (minutos inteiros entre 1 e 7 dias). Valor ausente usa o padrao. */
export function reservationTtlMinutes(raw?: string | number | null) {
  if (raw === undefined || raw === null || raw === "") return DEFAULT_RESERVATION_TTL_MINUTES;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > MAX_RESERVATION_TTL_MINUTES) {
    throw new DomainError(`TTL de reserva invalido: use minutos inteiros entre 1 e ${MAX_RESERVATION_TTL_MINUTES}.`);
  }
  return value;
}

/** Momento em que a reserva iniciada em `from` expira. */
export function reservationExpiresAt(from: Date, ttlMinutes: number) {
  return new Date(from.getTime() + ttlMinutes * 60_000);
}
