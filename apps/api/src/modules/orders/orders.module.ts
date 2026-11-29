import { Module } from "@nestjs/common";
import { PrismaModule } from "../../infrastructure/prisma/prisma.module";
import { PRODUCT_REPOSITORY } from "../catalog/catalog.tokens";
import { CUSTOMER_REPOSITORY, ORDER_REPOSITORY, RESERVATION_TTL_MINUTES } from "./orders.tokens";
import { reservationTtlMinutes } from "./domain/reservation-policy";
import { CreateOrderUseCase } from "./application/create-order.use-case";
import { OrdersController } from "./presentation/orders.controller";
import { PrismaCustomerRepository } from "./infrastructure/prisma/prisma-customer.repository";
import { PrismaOrderRepository } from "./infrastructure/prisma/prisma-order.repository";
import { PrismaProductRepository } from "../catalog/infrastructure/prisma/prisma-product.repository";
import { PaymentsModule } from "../payments/payments.module";
import { InventoryModule } from "../inventory/inventory.module";
import { UpdateOrderStatusUseCase } from "./application/update-order-status.use-case";
import { ExpireStockReservationsService } from "./application/expire-stock-reservations.service";
import { DeleteOrderUseCase } from "./application/delete-order.use-case";
import { GetAdminOrderSummaryUseCase } from "./application/use-cases/get-admin-order-summary.use-case";
import { OrderRepository } from "./domain/repositories/order.repository";
import { DailyDataCleanupService } from "./application/daily-data-cleanup.service";
import { DemoOrdersCleanupService } from "./application/demo-orders-cleanup.service";

@Module({
  imports: [PrismaModule, PaymentsModule, InventoryModule],
  controllers: [OrdersController],
  providers: [
    CreateOrderUseCase,
    UpdateOrderStatusUseCase,
    ExpireStockReservationsService,
    DeleteOrderUseCase,
    DailyDataCleanupService,
    {
      provide: DemoOrdersCleanupService,
      useFactory: (orderRepository: OrderRepository, deleteOrder: DeleteOrderUseCase) => new DemoOrdersCleanupService(orderRepository, deleteOrder),
      inject: [ORDER_REPOSITORY, DeleteOrderUseCase]
    },
    {
      provide: GetAdminOrderSummaryUseCase,
      useFactory: (orderRepository: OrderRepository) => new GetAdminOrderSummaryUseCase(orderRepository, () => new Date()),
      inject: [ORDER_REPOSITORY]
    },
    {
      provide: RESERVATION_TTL_MINUTES,
      useFactory: () => reservationTtlMinutes(process.env.ORDER_RESERVATION_TTL_MINUTES)
    },
    {
      provide: ORDER_REPOSITORY,
      useClass: PrismaOrderRepository
    },
    {
      provide: CUSTOMER_REPOSITORY,
      useClass: PrismaCustomerRepository
    },
    {
      provide: PRODUCT_REPOSITORY,
      useClass: PrismaProductRepository
    }
  ]
})
export class OrdersModule {}
