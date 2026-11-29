import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../infrastructure/prisma/prisma.service";
import { Product } from "../../catalog/domain/entities/product.entity";
import { ProductRepository } from "../../catalog/domain/repositories/product.repository";
import { Category } from "../../catalog/domain/entities/category.entity";
import { MeasurementUnit } from "../../inventory/domain/entities/measurement-unit.entity";
import { Stock } from "../../inventory/domain/entities/stock.entity";
import { StockRepository } from "../../inventory/domain/repositories/stock.repository";
import { Quantity } from "../../shared/domain/value-objects/quantity.value-object";
import { PaymentGateway } from "../../payments/domain/payment-gateway";
import { PaymentMethod, PaymentStatus } from "../domain/entities/payment.entity";
import { CustomerRepository } from "../domain/repositories/customer.repository";
import { OrderRepository } from "../domain/repositories/order.repository";
import { CreateOrderUseCase } from "./create-order.use-case";
import { UpdateOrderStatusUseCase } from "./update-order-status.use-case";
import { DeleteOrderUseCase } from "./delete-order.use-case";
import { ExpireStockReservationsService } from "./expire-stock-reservations.service";
import { DemoOrdersCleanupService, demoOrderRetentionHours } from "./demo-orders-cleanup.service";
import { OrderStatus } from "../domain/entities/order.entity";

const PRODUCT_ID = "10000000-0000-4000-8000-000000000001";
const STOCK_ID = "20000000-0000-4000-8000-000000000001";

const KG_ID = "00000000-0000-4000-8000-000000000102";

type Scenario = {
  allowsFraction?: boolean;
  abbreviation?: string;
  available?: number;
  priceCents?: number;
  withStock?: boolean;
  gatewayExpiresAt?: Date | null;
  items: Array<{ productSlug: string; quantity: number; variantId?: string | null }>;
};

async function runCreateOrder(scenario: Scenario) {
  const unit = MeasurementUnit.create({
    id: KG_ID,
    name: "Unidade",
    abbreviation: scenario.abbreviation ?? "un",
    allowsFraction: scenario.allowsFraction ?? false
  });
  const stock = Stock.create({ id: STOCK_ID, productId: PRODUCT_ID, availableQuantity: scenario.available ?? 50, unit });
  const product = Product.create({
    id: PRODUCT_ID,
    name: "Cafeteira",
    slug: "cafeteira",
    description: "Compacta",
    priceCents: scenario.priceCents ?? 2000,
    category: Category.create({ name: "Cafe", slug: "cafe" }),
    stock: scenario.withStock === false ? null : stock
  });
  const products = { findBySlug: async () => product } as unknown as ProductRepository;
  const reserved: string[] = [];
  const stocks = {
    reserve: async (_productId: string, _variantId: string | null, quantity: Quantity) => { reserved.push(quantity.toDecimalString()); return stock; }
  } as unknown as StockRepository;
  let gatewayItems: unknown[] = [];
  const gateway = {
    createPayment: async (input: { items: unknown[] }) => {
      gatewayItems = input.items;
      return { provider: "mock" as const, gatewayReference: "pay-1", externalReference: "ext-1", status: PaymentStatus.PENDING, checkoutUrl: null, qrCodeText: "pix", qrCodeBase64: null, instructions: [], expiresAt: scenario.gatewayExpiresAt === undefined ? new Date(Date.now() + 60000) : scenario.gatewayExpiresAt, raw: {} };
    }
  } as unknown as PaymentGateway;
  const customers = { findByEmail: async () => null, save: async () => undefined } as unknown as CustomerRepository;
  let savedOrderId: string | null = null;
  const orders = { save: async (order: { id: string }) => { savedOrderId = order.id; } } as unknown as OrderRepository;
  const prisma = { $transaction: async (callback: (tx: Prisma.TransactionClient) => Promise<void>) => callback({} as Prisma.TransactionClient) } as unknown as PrismaService;

  const execute = () =>
    new CreateOrderUseCase(products, stocks, gateway, customers, orders, prisma, 45).execute({
      customer: { name: "Maria", email: "maria@example.com", phone: "11999999999" },
      shippingAddress: { cep: "01001000", street: "Rua A", number: "1", district: "Centro", city: "Sao Paulo", state: "SP" },
      shippingRegion: "capital",
      paymentMethod: PaymentMethod.PIX,
      items: scenario.items
    });

  return { execute, reserved, gatewayItems: () => gatewayItems, savedOrderId: () => savedOrderId };
}

test("create order usa mocks, calcula total e reserva estoque", async () => {
  const run = await runCreateOrder({ items: [{ productSlug: "cafeteira", quantity: 2 }] });
  const order = await run.execute();

  assert.equal(order.totalCents, 5500);
  assert.equal(order.status, OrderStatus.AWAITING_PAYMENT);
  assert.deepEqual(run.reserved, ["2.000"]);
  assert.equal(run.savedOrderId(), order.id);
  assert.equal(order.items[0].unitAbbreviation, "un");
});

test("create order fracionado grava snapshot da sigla, arredonda por item e reserva exato", async () => {
  const run = await runCreateOrder({ allowsFraction: true, abbreviation: "kg", priceCents: 4990, items: [{ productSlug: "cafeteira", quantity: 0.5 }] });
  const order = await run.execute();

  assert.equal(order.items[0].quantity, 0.5);
  assert.equal(order.items[0].unitAbbreviation, "kg");
  assert.equal(order.items[0].totalCents, 2495);
  assert.equal(order.totalCents, 2495 + 1500);
  assert.deepEqual(run.reserved, ["0.500"]);
  assert.deepEqual(run.gatewayItems(), [
    { productId: PRODUCT_ID, productName: "Cafeteira", quantity: 0.5, unitAbbreviation: "kg", unitPriceCents: 4990, totalCents: 2495, variantId: null }
  ]);
});

test("create order soma linhas do mesmo produto em milesimos (0,1 + 0,2 = 0,3)", async () => {
  const run = await runCreateOrder({
    allowsFraction: true,
    abbreviation: "kg",
    items: [{ productSlug: "cafeteira", quantity: 0.1 }, { productSlug: "cafeteira", quantity: 0.2 }]
  });
  const order = await run.execute();
  assert.equal(order.items.length, 1);
  assert.deepEqual(run.reserved, ["0.300"]);
});

test("create order rejeita fracao em unidade inteira, precisao invalida e quantidade nao positiva", async () => {
  const whole = await runCreateOrder({ items: [{ productSlug: "cafeteira", quantity: 1.5 }] });
  await assert.rejects(() => whole.execute(), /deve ser um numero inteiro/);
  assert.deepEqual(whole.reserved, []);

  for (const quantity of [1.2345, 0, -1, Number.NaN]) {
    const run = await runCreateOrder({ allowsFraction: true, abbreviation: "kg", items: [{ productSlug: "cafeteira", quantity }] });
    await assert.rejects(() => run.execute(), /maior que zero e ter no maximo 3 casas decimais/);
  }
});

test("create order impoe o teto de 10 por item, inclusive somando linhas", async () => {
  const over = await runCreateOrder({ items: [{ productSlug: "cafeteira", quantity: 11 }] });
  await assert.rejects(() => over.execute(), /Quantidade maxima por pedido para cafeteira e 10\./);

  const split = await runCreateOrder({ items: [{ productSlug: "cafeteira", quantity: 6 }, { productSlug: "cafeteira", quantity: 5 }] });
  await assert.rejects(() => split.execute(), /Quantidade maxima por pedido/);

  const exact = await runCreateOrder({ items: [{ productSlug: "cafeteira", quantity: 10 }] });
  assert.equal((await exact.execute()).items[0].quantity, 10);

  const fractionalOver = await runCreateOrder({ allowsFraction: true, abbreviation: "kg", items: [{ productSlug: "cafeteira", quantity: 10.001 }] });
  await assert.rejects(() => fractionalOver.execute(), /Quantidade maxima/);
});

test("create order rejeita produto sem estoque", async () => {
  const run = await runCreateOrder({ withStock: false, items: [{ productSlug: "cafeteira", quantity: 1 }] });
  await assert.rejects(() => run.execute(), /Produto indisponivel: cafeteira/);
});

test("delete order libera exatamente a quantidade fracionada reservada", async () => {
  const run = await runCreateOrder({ allowsFraction: true, abbreviation: "kg", items: [{ productSlug: "cafeteira", quantity: 0.5 }] });
  const order = await run.execute();
  const released: string[] = [];
  const orders = { findById: async () => order, delete: async () => undefined } as unknown as OrderRepository;
  const stocks = { release: async (_p: string, _v: string | null, quantity: Quantity) => { released.push(quantity.toDecimalString()); } } as unknown as StockRepository;
  const prisma = { $transaction: async (callback: (tx: Prisma.TransactionClient) => Promise<void>) => callback({} as Prisma.TransactionClient) } as unknown as PrismaService;
  await new DeleteOrderUseCase(orders, stocks, prisma).execute(order.id);
  assert.deepEqual(released, ["0.500"]);
});

test("update order status rejeita pedido inexistente", async () => {
  const orders = { findById: async () => null } as unknown as OrderRepository;
  await assert.rejects(() => new UpdateOrderStatusUseCase(orders, {} as StockRepository, {} as PrismaService).execute({ orderId: "40000000-0000-4000-8000-000000000001", status: OrderStatus.PAID }), /nao encontrado/);
});

test("delete order remove pedido inexistente somente depois da validacao", async () => {
  const orders = { findById: async () => null } as unknown as OrderRepository;
  const stocks = {} as StockRepository;
  const prisma = {} as PrismaService;
  await assert.rejects(() => new DeleteOrderUseCase(orders, stocks, prisma).execute("40000000-0000-4000-8000-000000000001"), /nao encontrado/);
});

const txPrisma = { $transaction: async (callback: (tx: Prisma.TransactionClient) => Promise<void>) => callback({} as Prisma.TransactionClient) } as unknown as PrismaService;

function stockSpy() {
  const calls: string[] = [];
  const record = (kind: string) => async (_p: string, _v: string | null, quantity: Quantity) => { calls.push(`${kind}:${quantity.toDecimalString()}`); };
  return { calls, stocks: { release: record("release"), consume: record("consume") } as unknown as StockRepository };
}

test("create order sem prazo do gateway expira a reserva pelo TTL configurado", async () => {
  const before = Date.now();
  const order = await (await runCreateOrder({ gatewayExpiresAt: null, items: [{ productSlug: "cafeteira", quantity: 1 }] })).execute();
  const expiresAt = order.payment?.expiresAt?.getTime() ?? 0;
  assert.ok(expiresAt >= before + 45 * 60_000 && expiresAt <= Date.now() + 45 * 60_000);
});

test("update order status baixa a reserva ao pagar e libera ao cancelar pedido pendente", async () => {
  const paidOrder = await (await runCreateOrder({ items: [{ productSlug: "cafeteira", quantity: 2 }] })).execute();
  const paid = stockSpy();
  let saved = 0;
  const orders = (order: unknown) => ({ findById: async () => order, save: async () => { saved += 1; } }) as unknown as OrderRepository;
  await new UpdateOrderStatusUseCase(orders(paidOrder), paid.stocks, txPrisma).execute({ orderId: paidOrder.id, status: OrderStatus.PAID });
  assert.deepEqual(paid.calls, ["consume:2.000"]);

  // Pago -> em preparo nao mexe mais no estoque.
  await new UpdateOrderStatusUseCase(orders(paidOrder), paid.stocks, txPrisma).execute({ orderId: paidOrder.id, status: OrderStatus.PREPARING });
  assert.deepEqual(paid.calls, ["consume:2.000"]);

  const cancelOrder = await (await runCreateOrder({ items: [{ productSlug: "cafeteira", quantity: 3 }] })).execute();
  const cancelled = stockSpy();
  await new UpdateOrderStatusUseCase(orders(cancelOrder), cancelled.stocks, txPrisma).execute({ orderId: cancelOrder.id, status: OrderStatus.CANCELLED });
  assert.deepEqual(cancelled.calls, ["release:3.000"]);
  assert.equal(saved, 3);
});

test("delete order de pedido pago nao devolve estoque ja baixado", async () => {
  const order = await (await runCreateOrder({ items: [{ productSlug: "cafeteira", quantity: 1 }] })).execute();
  order.changeStatus(OrderStatus.PAID);
  const spy = stockSpy();
  const orders = { findById: async () => order, delete: async () => undefined } as unknown as OrderRepository;
  await new DeleteOrderUseCase(orders, spy.stocks, txPrisma).execute(order.id);
  assert.deepEqual(spy.calls, []);
});

test("agendamento cancela pedidos vencidos, devolve o estoque e usa o TTL no corte", async () => {
  const order = await (await runCreateOrder({ items: [{ productSlug: "cafeteira", quantity: 2 }] })).execute();
  const now = new Date("2026-11-28T12:00:00Z");
  let cutoff: Date | null = null;
  const saved: string[] = [];
  const orders = {
    findExpiredAwaitingPayment: async (_now: Date, createdBefore: Date) => { cutoff = createdBefore; return [order]; },
    save: async (o: { status: string }) => { saved.push(o.status); }
  } as unknown as OrderRepository;
  const spy = stockSpy();
  const expired = await new ExpireStockReservationsService(orders, spy.stocks, txPrisma, 30).expireReservations(now);
  assert.equal(expired, 1);
  assert.deepEqual(spy.calls, ["release:2.000"]);
  assert.deepEqual(saved, [OrderStatus.CANCELLED]);
  assert.equal((cutoff as Date | null)?.toISOString(), "2026-11-28T11:30:00.000Z");
});

test("agendamento continua quando um pedido falha", async () => {
  const bad = await (await runCreateOrder({ items: [{ productSlug: "cafeteira", quantity: 1 }] })).execute();
  const good = await (await runCreateOrder({ items: [{ productSlug: "cafeteira", quantity: 1 }] })).execute();
  const orders = { findExpiredAwaitingPayment: async () => [bad, good], save: async () => undefined } as unknown as OrderRepository;
  let calls = 0;
  const stocks = { release: async () => { calls += 1; if (calls === 1) throw new Error("falha"); } } as unknown as StockRepository;
  const service = new ExpireStockReservationsService(orders, stocks, txPrisma, 30);
  (service as unknown as { logger: { error: () => void; log: () => void } }).logger = { error: () => undefined, log: () => undefined };
  assert.equal(await service.expireReservations(new Date()), 1);
});

test("limpeza demo exclui pedidos do usuario demo mais antigos que a retencao e isola falhas", async () => {
  process.env.DEMO_USER_EMAIL = "Demo@Store.local";
  const now = new Date("2026-11-29T12:00:00.000Z");
  let query: { email: string; createdBefore: Date } | null = null;
  const orders = { findIdsByUserEmailCreatedBefore: async (email: string, createdBefore: Date) => { query = { email, createdBefore }; return ["a", "b", "c"]; } } as unknown as OrderRepository;
  const deleted: string[] = [];
  const deleteOrder = { execute: async (id: string) => { if (id === "b") throw new Error("falha"); deleted.push(id); } } as unknown as DeleteOrderUseCase;

  const removed = await new DemoOrdersCleanupService(orders, deleteOrder, 24).clean(now);
  assert.equal(removed, 2);
  assert.deepEqual(deleted, ["a", "c"]);
  assert.deepEqual(query, { email: "demo@store.local", createdBefore: new Date("2026-11-28T12:00:00.000Z") });
  delete process.env.DEMO_USER_EMAIL;
});

test("limpeza demo nao faz nada sem DEMO_USER_EMAIL; retencao invalida usa 24h", async () => {
  delete process.env.DEMO_USER_EMAIL;
  const orders = { findIdsByUserEmailCreatedBefore: async () => { throw new Error("nao deveria consultar"); } } as unknown as OrderRepository;
  assert.equal(await new DemoOrdersCleanupService(orders, {} as DeleteOrderUseCase, 24).clean(), 0);
  assert.equal(demoOrderRetentionHours(undefined), 24);
  assert.equal(demoOrderRetentionHours("0"), 24);
  assert.equal(demoOrderRetentionHours("1.5"), 24);
  assert.equal(demoOrderRetentionHours("6"), 6);
});
