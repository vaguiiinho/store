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
      return { provider: "mock" as const, gatewayReference: "pay-1", externalReference: "ext-1", status: PaymentStatus.PENDING, checkoutUrl: null, qrCodeText: "pix", qrCodeBase64: null, instructions: [], expiresAt: new Date(Date.now() + 60000), raw: {} };
    }
  } as unknown as PaymentGateway;
  const customers = { findByEmail: async () => null, save: async () => undefined } as unknown as CustomerRepository;
  let savedOrderId: string | null = null;
  const orders = { save: async (order: { id: string }) => { savedOrderId = order.id; } } as unknown as OrderRepository;
  const prisma = { $transaction: async (callback: (tx: Prisma.TransactionClient) => Promise<void>) => callback({} as Prisma.TransactionClient) } as unknown as PrismaService;

  const execute = () =>
    new CreateOrderUseCase(products, stocks, gateway, customers, orders, prisma).execute({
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
  await assert.rejects(() => new UpdateOrderStatusUseCase(orders).execute({ orderId: "40000000-0000-4000-8000-000000000001", status: OrderStatus.PAID }), /nao encontrado/);
});

test("delete order remove pedido inexistente somente depois da validacao", async () => {
  const orders = { findById: async () => null } as unknown as OrderRepository;
  const stocks = {} as StockRepository;
  const prisma = {} as PrismaService;
  await assert.rejects(() => new DeleteOrderUseCase(orders, stocks, prisma).execute("40000000-0000-4000-8000-000000000001"), /nao encontrado/);
});
