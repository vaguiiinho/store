import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { demoUserEmail } from "../../auth/domain/user";
import { ORDER_REPOSITORY } from "../orders.tokens";
import { OrderRepository } from "../domain/repositories/order.repository";
import { DeleteOrderUseCase } from "./delete-order.use-case";

const CHECK_INTERVAL_MS = 60 * 60 * 1000;
export const DEFAULT_DEMO_ORDER_RETENTION_HOURS = 24;

/** DEMO_ORDER_RETENTION_HOURS: inteiro > 0; valor ausente ou invalido usa o padrao (24h). */
export function demoOrderRetentionHours(raw: string | undefined) {
  const hours = Number(raw);
  return Number.isInteger(hours) && hours > 0 ? hours : DEFAULT_DEMO_ORDER_RETENTION_HOURS;
}

/**
 * Agendamento (a cada hora): exclui os pedidos do usuario demo mais antigos que a retencao, para o
 * acesso publico de demonstracao nao acumular pedidos. Usa DeleteOrderUseCase, que devolve ao
 * estoque a reserva de pedidos ainda pendentes. Desligado quando DEMO_USER_EMAIL nao esta configurado.
 */
@Injectable()
export class DemoOrdersCleanupService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DemoOrdersCleanupService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(ORDER_REPOSITORY) private readonly orders: OrderRepository,
    private readonly deleteOrder: DeleteOrderUseCase,
    private readonly retentionHours: number = demoOrderRetentionHours(process.env.DEMO_ORDER_RETENTION_HOURS)
  ) {}

  async onModuleInit() {
    if (!demoUserEmail()) return;
    await this.clean();
    this.timer = setInterval(() => void this.clean(), CHECK_INTERVAL_MS);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async clean(now = new Date()) {
    const email = demoUserEmail();
    if (!email || this.running) return 0;
    this.running = true;
    let removed = 0;

    try {
      const createdBefore = new Date(now.getTime() - this.retentionHours * 60 * 60 * 1000);
      const ids = await this.orders.findIdsByUserEmailCreatedBefore(email, createdBefore);

      for (const id of ids) {
        try {
          await this.deleteOrder.execute(id);
          removed += 1;
        } catch (error) {
          // Um pedido com problema nao bloqueia os demais.
          this.logger.error(`Falha ao excluir o pedido demo ${id}.`, error instanceof Error ? error.stack : undefined);
        }
      }

      if (removed > 0) this.logger.log(`${removed} pedido(s) do usuario demo excluido(s).`);
      return removed;
    } catch (error) {
      this.logger.error("Falha na limpeza dos pedidos do usuario demo.", error instanceof Error ? error.stack : undefined);
      return removed;
    } finally {
      this.running = false;
    }
  }
}
