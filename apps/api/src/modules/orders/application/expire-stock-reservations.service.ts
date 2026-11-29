import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../infrastructure/prisma/prisma.service";
import { STOCK_REPOSITORY } from "../../inventory/inventory.tokens";
import { StockRepository } from "../../inventory/domain/repositories/stock.repository";
import { ORDER_REPOSITORY, RESERVATION_TTL_MINUTES } from "../orders.tokens";
import { OrderRepository } from "../domain/repositories/order.repository";
import { OrderStatus } from "../domain/entities/order.entity";
import { DEFAULT_RESERVATION_TTL_MINUTES, reservationExpiresAt } from "../domain/reservation-policy";

const CHECK_INTERVAL_MS = 60_000;

/**
 * Agendamento (a cada minuto): pedidos nao pagos cuja reserva venceu sao cancelados e o estoque
 * reservado volta ao disponivel. O carrinho do cliente ja foi esvaziado ao criar o pedido.
 */
@Injectable()
export class ExpireStockReservationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ExpireStockReservationsService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    @Inject(STOCK_REPOSITORY) private readonly stockRepository: StockRepository,
    private readonly prisma: PrismaService,
    @Inject(RESERVATION_TTL_MINUTES) private readonly reservationTtl: number = DEFAULT_RESERVATION_TTL_MINUTES
  ) {}

  async onModuleInit() {
    await this.expireReservations();
    this.timer = setInterval(() => void this.expireReservations(), CHECK_INTERVAL_MS);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async expireReservations(now = new Date()) {
    if (this.running) return 0;
    this.running = true;
    let expired = 0;

    try {
      const createdBefore = reservationExpiresAt(now, -this.reservationTtl);
      const orders = await this.orderRepository.findExpiredAwaitingPayment(now, createdBefore);

      for (const order of orders) {
        try {
          await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
            if (order.changeStatus(OrderStatus.CANCELLED) === "release") {
              for (const item of order.items) {
                await this.stockRepository.release(item.productId, item.variantId, item.quantityValue, tx);
              }
            }
            await this.orderRepository.save(order, tx);
          });
          expired += 1;
        } catch (error) {
          // Um pedido com problema nao bloqueia os demais.
          this.logger.error(`Falha ao expirar o pedido ${order.number}.`, error instanceof Error ? error.stack : undefined);
        }
      }

      if (expired > 0) this.logger.log(`${expired} pedido(s) expirado(s); estoque reservado devolvido.`);
      return expired;
    } catch (error) {
      this.logger.error("Falha ao expirar reservas de estoque.", error instanceof Error ? error.stack : undefined);
      return expired;
    } finally {
      this.running = false;
    }
  }
}
