import { Prisma } from "@prisma/client";
import { Quantity } from "../../../shared/domain/value-objects/quantity.value-object";
import { Stock } from "../entities/stock.entity";

export interface StockRepository {
  findByProductId(productId: string): Promise<Stock | null>;
  findByProductAndVariant(
    productId: string,
    variantId?: string | null
  ): Promise<Stock | null>;
  reserve(
    productId: string,
    variantId: string | null,
    quantity: Quantity,
    tx?: Prisma.TransactionClient
  ): Promise<Stock>;
  release(
    productId: string,
    variantId: string | null,
    quantity: Quantity,
    tx?: Prisma.TransactionClient
  ): Promise<Stock>;
  /** Baixa atomica da reserva (reservado -= quantidade), usada quando o pedido e pago. */
  consume(
    productId: string,
    variantId: string | null,
    quantity: Quantity,
    tx?: Prisma.TransactionClient
  ): Promise<Stock>;
  save(stock: Stock, tx?: Prisma.TransactionClient): Promise<void>;
  /**
   * Atualiza somente `unitId` (evita lost update das quantidades). Com `requireIntegerQuantities`,
   * a troca so ocorre se as quantidades forem inteiras (guarda atomica no banco).
   */
  changeUnit(stockId: string, unitId: string, requireIntegerQuantities: boolean): Promise<void>;
  adjustAvailable(productId: string, variantId: string | null, delta: number): Promise<Stock>;
}
