import { Prisma } from "@prisma/client";
import { Quantity } from "../../modules/shared/domain/value-objects/quantity.value-object";

/** Prisma.Decimal -> Quantity sem ponto flutuante (colunas DECIMAL(12,3)). */
export function decimalToQuantity(decimal: Prisma.Decimal, field = "Quantidade") {
  return Quantity.fromDecimalString(decimal.toFixed(3), field);
}
