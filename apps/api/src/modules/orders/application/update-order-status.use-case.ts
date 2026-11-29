import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../infrastructure/prisma/prisma.service";
import { DomainError } from "../../shared/domain/errors/domain-error";
import { STOCK_REPOSITORY } from "../../inventory/inventory.tokens";
import { StockRepository } from "../../inventory/domain/repositories/stock.repository";
import { ORDER_REPOSITORY } from "../orders.tokens";
import { OrderRepository } from "../domain/repositories/order.repository";
import { OrderStatus } from "../domain/entities/order.entity";
import { Order } from "../domain/entities/order.entity";

export type UpdateOrderStatusInput = {
  orderId: string;
  status: OrderStatus;
};
export type UpdateOrderStatusOutput = Order;

/** Troca o status e aplica no estoque o efeito decidido pelo dominio (liberar ou baixar a reserva). */
@Injectable()
export class UpdateOrderStatusUseCase {
  constructor(
    @Inject(ORDER_REPOSITORY)
    private readonly orderRepository: OrderRepository,
    @Inject(STOCK_REPOSITORY)
    private readonly stockRepository: StockRepository,
    private readonly prisma: PrismaService
  ) {}

  async execute(input: UpdateOrderStatusInput): Promise<UpdateOrderStatusOutput> {
    const order = await this.orderRepository.findById(input.orderId);

    if (!order) {
      throw new DomainError("Pedido nao encontrado.");
    }

    const effect = order.changeStatus(input.status);

    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const item of order.items) {
        if (effect === "release") await this.stockRepository.release(item.productId, item.variantId, item.quantityValue, tx);
        if (effect === "consume") await this.stockRepository.consume(item.productId, item.variantId, item.quantityValue, tx);
      }
      await this.orderRepository.save(order, tx);
    });

    return order;
  }
}
