import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolve } from "node:path";
import { readFile } from "node:fs/promises";
import test, { after, before, beforeEach } from "node:test";
import { PostgreSqlContainer, StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { PrismaService } from "../src/infrastructure/prisma/prisma.service";
import { Category } from "../src/modules/catalog/domain/entities/category.entity";
import { Product } from "../src/modules/catalog/domain/entities/product.entity";
import { PrismaCategoryRepository } from "../src/modules/catalog/infrastructure/prisma/prisma-category.repository";
import { PrismaProductRepository } from "../src/modules/catalog/infrastructure/prisma/prisma-product.repository";
import { Quantity } from "../src/modules/shared/domain/value-objects/quantity.value-object";
import { MeasurementUnit } from "../src/modules/inventory/domain/entities/measurement-unit.entity";
import { Stock } from "../src/modules/inventory/domain/entities/stock.entity";
import { PrismaMeasurementUnitRepository } from "../src/modules/inventory/infrastructure/prisma/prisma-measurement-unit.repository";
import { PrismaStockRepository } from "../src/modules/inventory/infrastructure/prisma/prisma-stock.repository";
import { Address } from "../src/modules/orders/domain/entities/address.entity";
import { Customer } from "../src/modules/orders/domain/entities/customer.entity";
import { Order, OrderStatus } from "../src/modules/orders/domain/entities/order.entity";
import { OrderItem } from "../src/modules/orders/domain/entities/order-item.entity";
import { Payment, PaymentMethod } from "../src/modules/orders/domain/entities/payment.entity";
import { PrismaCustomerRepository } from "../src/modules/orders/infrastructure/prisma/prisma-customer.repository";
import { PrismaOrderRepository } from "../src/modules/orders/infrastructure/prisma/prisma-order.repository";

const qty = (value: number) => Quantity.create(value, { allowsFraction: true });
const execFileAsync = promisify(execFile);
const CATEGORY_ID = "00000000-0000-4000-8000-000000000001";
const PRODUCT_ID = "10000000-0000-4000-8000-000000000001";
const STOCK_ID = "20000000-0000-4000-8000-000000000001";
const UNIT_ID = "00000000-0000-4000-8000-000000000101";
const UNIT_KG_ID = "00000000-0000-4000-8000-000000000102";
const CUSTOMER_ID = "70000000-0000-4000-8000-000000000001";
const ADDRESS_ID = "50000000-0000-4000-8000-000000000001";
const ORDER_ID = "40000000-0000-4000-8000-000000000001";
const ITEM_ID = "60000000-0000-4000-8000-000000000001";
const PAYMENT_ID = "80000000-0000-4000-8000-000000000001";

let container: StartedPostgreSqlContainer;
let prisma: PrismaService;

before(async () => {
  container = await new PostgreSqlContainer("postgres:16-alpine").start();
  process.env.DATABASE_URL = container.getConnectionUri();
  await execFileAsync(resolve(process.cwd(), "node_modules/.bin/prisma"), ["migrate", "deploy", "--schema", resolve(process.cwd(), "prisma/schema.prisma")], {
    env: { ...process.env, DATABASE_URL: container.getConnectionUri() }
  });
  prisma = new PrismaService();
  await prisma.$connect();
}, { timeout: 120_000 });

beforeEach(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "Payment", "OrderItem", "Order", "Address", "CartItem", "Cart", "Stock", "Variant", "Product", "Category", "MeasurementUnit", "Customer" RESTART IDENTITY CASCADE');
});

after(async () => {
  await prisma?.$disconnect();
  await container?.stop();
});

test("PrismaCategoryRepository salva, lista e recupera categoria", async () => {
  const repository = new PrismaCategoryRepository(prisma);
  const category = Category.create({ id: CATEGORY_ID, name: "Cafe", slug: "cafe" });
  await repository.save(category);
  assert.equal((await repository.findBySlug("cafe"))?.id, CATEGORY_ID);
  assert.equal((await repository.findAll()).length, 1);
});

test("repositorios de produto e estoque persistem agregado com unidade e reserva atomica", async () => {
  const categories = new PrismaCategoryRepository(prisma);
  const units = new PrismaMeasurementUnitRepository(prisma);
  const products = new PrismaProductRepository(prisma);
  const stocks = new PrismaStockRepository(prisma);
  const category = Category.create({ id: CATEGORY_ID, name: "Cafe", slug: "cafe" });
  const unit = MeasurementUnit.create({ id: UNIT_ID, name: "Unidade", abbreviation: "un" });
  await categories.save(category);
  await units.save(unit);
  await products.save(Product.create({
    id: PRODUCT_ID,
    name: "Cafeteira",
    slug: "cafeteira",
    description: "Compacta",
    priceCents: 2000,
    category,
    stock: Stock.create({ id: STOCK_ID, productId: PRODUCT_ID, availableQuantity: 5, unit })
  }));

  const found = await products.findBySlug("cafeteira");
  assert.equal(found?.stock?.available, 5);
  assert.equal(found?.stock?.unit.abbreviation, "un");
  assert.equal(found?.category.id, CATEGORY_ID);
  assert.equal((await stocks.reserve(PRODUCT_ID, null, qty(2))).available, 3);
  assert.equal((await stocks.release(PRODUCT_ID, null, qty(1))).reserved, 1);
});

test("update de produto troca categoria sem tocar em estoque; changeUnit so altera a unidade", async () => {
  const categories = new PrismaCategoryRepository(prisma);
  const units = new PrismaMeasurementUnitRepository(prisma);
  const products = new PrismaProductRepository(prisma);
  const stocks = new PrismaStockRepository(prisma);
  const cafe = Category.create({ id: CATEGORY_ID, name: "Cafe", slug: "cafe" });
  const cha = Category.create({ name: "Cha", slug: "cha" });
  const un = MeasurementUnit.create({ id: UNIT_ID, name: "Unidade", abbreviation: "un" });
  const kg = MeasurementUnit.create({ id: UNIT_KG_ID, name: "Quilo", abbreviation: "kg" });
  await categories.save(cafe);
  await categories.save(cha);
  await units.save(un);
  await units.save(kg);
  await products.save(Product.create({
    id: PRODUCT_ID, name: "Cafeteira", slug: "cafeteira", description: "Compacta", priceCents: 2000, category: cafe,
    stock: Stock.create({ id: STOCK_ID, productId: PRODUCT_ID, availableQuantity: 5, unit: un })
  }));
  await stocks.reserve(PRODUCT_ID, null, qty(2));

  const loaded = (await products.findById(PRODUCT_ID))!;
  loaded.changeCategory(cha);
  loaded.updateDetails({ name: "Nova", slug: "nova", description: "d", priceCents: 10, images: [] });
  await prisma.stock.update({ where: { id: STOCK_ID }, data: { availableQuantity: 100 } });
  await products.update(loaded);
  const afterUpdate = (await products.findById(PRODUCT_ID))!;
  assert.equal(afterUpdate.category.id, cha.id);
  assert.equal(afterUpdate.name, "Nova");
  assert.equal(afterUpdate.stock?.available, 100, "update nao pode regravar o estoque lido antes");

  await stocks.changeUnit(STOCK_ID, UNIT_KG_ID, false);
  const afterUnit = (await stocks.findByProductId(PRODUCT_ID))!;
  assert.equal(afterUnit.unit.abbreviation, "kg");
  assert.equal(afterUnit.available, 100);
  assert.equal(afterUnit.reserved, 2);

  // Ajustes e reservas concorrentes nao podem se sobrescrever (ajuste atomico).
  await Promise.all([
    ...Array.from({ length: 10 }, () => stocks.adjustAvailable(PRODUCT_ID, null, 1)),
    ...Array.from({ length: 10 }, () => stocks.reserve(PRODUCT_ID, null, qty(1)))
  ]);
  const afterConcurrent = (await stocks.findByProductId(PRODUCT_ID))!;
  assert.equal(afterConcurrent.available, 100);
  assert.equal(afterConcurrent.reserved, 12);
  await assert.rejects(stocks.adjustAvailable(PRODUCT_ID, null, -101), /Estoque insuficiente/);
  assert.equal((await stocks.adjustAvailable(PRODUCT_ID, null, -100)).available, 0);

  assert.equal((await units.findByAbbreviation("KG"))?.id, UNIT_KG_ID);
  assert.equal((await units.countStocksByUnit())[UNIT_KG_ID], 1);
  assert.equal((await categories.countProductsByCategory())[cha.id], 1);
});

test("RESTRICT e unicidade viram DomainError em categoria e unidade", async () => {
  const categories = new PrismaCategoryRepository(prisma);
  const units = new PrismaMeasurementUnitRepository(prisma);
  const products = new PrismaProductRepository(prisma);
  const category = Category.create({ id: CATEGORY_ID, name: "Cafe", slug: "cafe" });
  const unit = MeasurementUnit.create({ id: UNIT_ID, name: "Unidade", abbreviation: "un" });
  await categories.save(category);
  await units.save(unit);
  await products.save(Product.create({
    id: PRODUCT_ID, name: "Cafeteira", slug: "cafeteira", description: "Compacta", priceCents: 2000, category,
    stock: Stock.create({ id: STOCK_ID, productId: PRODUCT_ID, unit })
  }));

  await assert.rejects(() => categories.delete(CATEGORY_ID), /Desative-a/);
  await assert.rejects(() => units.delete(UNIT_ID), /Desative-a/);
  await assert.rejects(() => categories.save(Category.create({ name: "Outra", slug: "cafe" })), /Ja existe uma categoria/);
  await assert.rejects(() => units.save(MeasurementUnit.create({ name: "Outra", abbreviation: "un" })), /Ja existe uma unidade/);
  // Indice funcional lower(abbreviation): o banco barra a corrida "UN" x "un".
  await assert.rejects(() => units.save(MeasurementUnit.create({ name: "Outra", abbreviation: "UN" })), /Ja existe uma unidade/);
  // Corridas entre validacao e escrita viram DomainError, nao 500.
  const ghostCategory = Category.create({ name: "Fantasma", slug: "fantasma" });
  await assert.rejects(() => products.save(Product.create({
    id: "00000000-0000-4000-8000-0000000000aa", name: "Orfao", slug: "orfao", description: "x", priceCents: 1, category: ghostCategory,
    stock: Stock.create({ productId: "00000000-0000-4000-8000-0000000000aa", unit })
  })), /Produto, categoria ou unidade nao encontrado|Categoria ou unidade nao encontrada/);
  await assert.rejects(() => new PrismaStockRepository(prisma).changeUnit(STOCK_ID, "00000000-0000-4000-8000-0000000000bb", false), /Unidade nao encontrada/);

  await products.delete(PRODUCT_ID);
  await categories.delete(CATEGORY_ID);
  await units.delete(UNIT_ID);
  assert.equal(await categories.findById(CATEGORY_ID), null);
});

test("repositorios de cliente e pedido persistem e reconstituem o pedido completo", async () => {
  const categories = new PrismaCategoryRepository(prisma);
  const products = new PrismaProductRepository(prisma);
  const customers = new PrismaCustomerRepository(prisma);
  const orders = new PrismaOrderRepository(prisma);
  const category = Category.create({ id: CATEGORY_ID, name: "Cafe", slug: "cafe" });
  const product = Product.create({ id: PRODUCT_ID, name: "Cafeteira", slug: "cafeteira", description: "Compacta", priceCents: 2000, category });
  await categories.save(category);
  await products.save(product);
  const customer = Customer.create({ id: CUSTOMER_ID, name: "Maria", email: "maria@example.com", phone: "11999999999" });
  await customers.save(customer);

  const order = Order.create({
    id: ORDER_ID,
    number: "ORD-TEST-1",
    customerId: customer.id,
    customer,
    shippingCents: 1500,
    shippingAddress: Address.create({ id: ADDRESS_ID, customerId: customer.id, cep: "01001000", street: "Rua A", number: "1", district: "Centro", city: "Sao Paulo", state: "SP" })
  });
  order.addItem(OrderItem.create({ id: ITEM_ID, productId: product.id, productName: product.name, quantity: 2, unitPriceCents: product.priceCents, unitAbbreviation: "un" }));
  order.payment = Payment.create({ id: PAYMENT_ID, orderId: order.id, method: PaymentMethod.PIX, amountCents: order.totalCents });
  await orders.save(order);

  const restored = await orders.findByNumber(order.number);
  assert.equal(restored?.items[0].unitAbbreviation, "un");
  assert.equal(restored?.customer?.email, "maria@example.com");
  assert.equal(restored?.items[0].totalCents, 4000);
  assert.equal(restored?.payment?.amountCents, 5500);

  const summary = await orders.summarize(new Date(Date.now() - 86_400_000));
  assert.deepEqual(summary.byStatus, [{ status: "CREATED", count: 1, totalCents: 5500 }]);
  assert.equal(summary.createdSince, 1);
  assert.equal((await orders.summarize(new Date(Date.now() + 86_400_000))).createdSince, 0);
});

async function seedFractionalProduct(options: { allowsFraction: boolean; available: number; reserved?: number }) {
  const units = new PrismaMeasurementUnitRepository(prisma);
  const categories = new PrismaCategoryRepository(prisma);
  const products = new PrismaProductRepository(prisma);
  const category = Category.create({ id: CATEGORY_ID, name: "Cafe", slug: "cafe" });
  const unit = MeasurementUnit.create({ id: UNIT_KG_ID, name: "Quilo", abbreviation: "kg", allowsFraction: options.allowsFraction });
  await categories.save(category);
  await units.save(unit);
  await products.save(Product.create({
    id: PRODUCT_ID, name: "Cafe granel", slug: "cafe-granel", description: "Graos", priceCents: 12990, category,
    stock: Stock.create({ id: STOCK_ID, productId: PRODUCT_ID, availableQuantity: options.available, reservedQuantity: options.reserved ?? 0, unit })
  }));
  return { units, products, stocks: new PrismaStockRepository(prisma), unit };
}

test("quantidades decimais fazem ida e volta exata e a unidade persiste allowsFraction", async () => {
  const { units, products, stocks } = await seedFractionalProduct({ allowsFraction: true, available: 12.345, reserved: 0.001 });
  const stock = (await products.findById(PRODUCT_ID))!.stock!;
  assert.equal(stock.available, 12.345);
  assert.equal(stock.availableQuantity.toDecimalString(), "12.345");
  assert.equal(stock.reserved, 0.001);
  assert.equal(stock.unit.allowsFraction, true);
  assert.equal((await units.findById(UNIT_KG_ID))?.allowsFraction, true);

  const reserved = await stocks.reserve(PRODUCT_ID, null, qty(0.5));
  assert.equal(reserved.available, 11.845);
  assert.equal(reserved.reserved, 0.501);
  const released = await stocks.release(PRODUCT_ID, null, qty(0.5));
  assert.equal(released.available, 12.345);
  assert.equal(released.reserved, 0.001);
  assert.equal((await stocks.adjustAvailable(PRODUCT_ID, null, 2.25)).available, 14.595);
  assert.equal((await stocks.adjustAvailable(PRODUCT_ID, null, -0.095)).available, 14.5);
  const row = await prisma.stock.findUniqueOrThrow({ where: { id: STOCK_ID } });
  assert.equal(row.availableQuantity.toFixed(3), "14.500");
});

test("reservas fracionadas concorrentes somam exatamente e respeitam o saldo", async () => {
  const { stocks } = await seedFractionalProduct({ allowsFraction: true, available: 1 });
  const results = await Promise.allSettled(Array.from({ length: 12 }, () => stocks.reserve(PRODUCT_ID, null, qty(0.1))));
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 10);
  assert.ok(results.filter((result) => result.status === "rejected").every((result) => /Estoque insuficiente/.test(String(result.reason))));
  const stock = (await stocks.findByProductId(PRODUCT_ID))!;
  assert.equal(stock.available, 0);
  assert.equal(stock.reserved, 1);
});

test("guarda do banco rejeita reserva e ajuste fracionados em unidade sem fracao", async () => {
  const { units, stocks, unit } = await seedFractionalProduct({ allowsFraction: true, available: 5 });
  // A unidade deixa de permitir fracao depois da leitura do estoque (corrida): a guarda atomica do UPDATE decide.
  await prisma.measurementUnit.update({ where: { id: unit.id }, data: { allowsFraction: false } });
  await assert.rejects(stocks.reserve(PRODUCT_ID, null, qty(0.5)), /numero inteiro para esta unidade/);
  await assert.rejects(stocks.adjustAvailable(PRODUCT_ID, null, 0.5), /numero inteiro para esta unidade/);
  const unchanged = (await stocks.findByProductId(PRODUCT_ID))!;
  assert.equal(unchanged.available, 5);
  assert.equal(unchanged.reserved, 0);
  assert.equal((await stocks.reserve(PRODUCT_ID, null, qty(2))).available, 3);
  assert.equal((await units.findById(UNIT_KG_ID))?.allowsFraction, false);
});

test("changeUnit com requireIntegerQuantities nao altera estoque fracionado", async () => {
  const { stocks, units } = await seedFractionalProduct({ allowsFraction: true, available: 2.5 });
  await units.save(MeasurementUnit.create({ id: UNIT_ID, name: "Unidade", abbreviation: "un" }));

  await assert.rejects(stocks.changeUnit(STOCK_ID, UNIT_ID, true), /quantidade fracionada/);
  assert.equal((await stocks.findByProductId(PRODUCT_ID))!.unit.id, UNIT_KG_ID);
  assert.equal(await units.countFractionalStocks(UNIT_KG_ID), 1);

  await stocks.changeUnit(STOCK_ID, UNIT_ID, false);
  assert.equal((await stocks.findByProductId(PRODUCT_ID))!.unit.id, UNIT_ID);
  assert.equal(await units.countFractionalStocks(UNIT_KG_ID), 0);
  assert.equal(await units.countFractionalStocks(UNIT_ID), 1);

  await prisma.stock.update({ where: { id: STOCK_ID }, data: { availableQuantity: "3.000", reservedQuantity: "1.000" } });
  await stocks.changeUnit(STOCK_ID, UNIT_KG_ID, true);
  assert.equal((await stocks.findByProductId(PRODUCT_ID))!.unit.id, UNIT_KG_ID);
  assert.equal(await units.countFractionalStocks(UNIT_KG_ID), 0);
  await prisma.stock.update({ where: { id: STOCK_ID }, data: { reservedQuantity: "0.500" } });
  assert.equal(await units.countFractionalStocks(UNIT_KG_ID), 1);
});

test("changeUnit distingue estoque inexistente e unidade inexistente", async () => {
  const { stocks } = await seedFractionalProduct({ allowsFraction: true, available: 2 });
  await assert.rejects(stocks.changeUnit("20000000-0000-4000-8000-0000000000ff", UNIT_KG_ID, true), /Estoque nao encontrado\./);
  await assert.rejects(stocks.changeUnit("20000000-0000-4000-8000-0000000000ff", UNIT_KG_ID, false), /Estoque nao encontrado\./);
  await assert.rejects(stocks.changeUnit(STOCK_ID, "00000000-0000-4000-8000-0000000000ff", false), /Unidade nao encontrada\./);
  assert.equal((await stocks.findByProductId(PRODUCT_ID))!.unit.id, UNIT_KG_ID);
});

test("pedido persiste quantidade fracionada e snapshot da sigla", async () => {
  await seedFractionalProduct({ allowsFraction: true, available: 5 });
  const customers = new PrismaCustomerRepository(prisma);
  const orders = new PrismaOrderRepository(prisma);
  const customer = Customer.create({ id: CUSTOMER_ID, name: "Maria", email: "maria@example.com", phone: "11999999999" });
  await customers.save(customer);
  const order = Order.create({
    id: ORDER_ID,
    number: "ORD-TEST-2",
    customerId: customer.id,
    customer,
    shippingCents: 1500,
    shippingAddress: Address.create({ id: ADDRESS_ID, customerId: customer.id, cep: "01001000", street: "Rua A", number: "1", district: "Centro", city: "Sao Paulo", state: "SP" })
  });
  order.addItem(OrderItem.create({ id: ITEM_ID, productId: PRODUCT_ID, productName: "Cafe granel", quantity: 0.5, unitPriceCents: 12990, unitAbbreviation: "kg" }));
  await orders.save(order);

  const restored = (await orders.findByNumber("ORD-TEST-2"))!;
  assert.equal(restored.items[0].quantity, 0.5);
  assert.equal(restored.items[0].quantityValue.toDecimalString(), "0.500");
  assert.equal(restored.items[0].unitAbbreviation, "kg");
  assert.equal(restored.items[0].totalCents, 6495);
  assert.equal(restored.subtotalCents, 6495);
  const row = await prisma.orderItem.findUniqueOrThrow({ where: { id: ITEM_ID } });
  assert.equal(row.totalCents, 6495);
  assert.equal(row.quantity.toFixed(3), "0.500");
});

async function seedPendingOrder(options: { quantity: number; expiresAt: Date | null; status?: OrderStatus }) {
  const customers = new PrismaCustomerRepository(prisma);
  const orders = new PrismaOrderRepository(prisma);
  const customer = Customer.create({ id: CUSTOMER_ID, name: "Maria", email: "maria@example.com", phone: "11999999999" });
  await customers.save(customer);
  const order = Order.create({
    id: ORDER_ID,
    number: "ORD-EXP-1",
    customerId: customer.id,
    customer,
    shippingAddress: Address.create({ id: ADDRESS_ID, customerId: customer.id, cep: "01001000", street: "Rua A", number: "1", district: "Centro", city: "Sao Paulo", state: "SP" })
  });
  order.addItem(OrderItem.create({ id: ITEM_ID, productId: PRODUCT_ID, productName: "Cafe granel", quantity: options.quantity, unitPriceCents: 12990, unitAbbreviation: "kg" }));
  order.payment = Payment.create({ id: PAYMENT_ID, orderId: order.id, method: PaymentMethod.PIX, amountCents: order.totalCents, expiresAt: options.expiresAt });
  order.markAwaitingPayment();
  if (options.status) order.changeStatus(options.status);
  await orders.save(order);
  return orders;
}

test("consume baixa a reserva de forma atomica sem devolver ao disponivel", async () => {
  const { stocks } = await seedFractionalProduct({ allowsFraction: true, available: 5, reserved: 1.5 });
  const consumed = await stocks.consume(PRODUCT_ID, null, qty(1));
  assert.equal(consumed.available, 5);
  assert.equal(consumed.reserved, 0.5);
  await assert.rejects(() => stocks.consume(PRODUCT_ID, null, qty(1)), /Nao ha estoque reservado suficiente/);
});

test("pedidos expirados incluem pagamento sem prazo criado antes do corte do TTL", async () => {
  await seedFractionalProduct({ allowsFraction: true, available: 5, reserved: 0.5 });
  const orders = await seedPendingOrder({ quantity: 0.5, expiresAt: null });
  const now = new Date();

  assert.equal((await orders.findExpiredAwaitingPayment(now, new Date(now.getTime() - 30 * 60_000))).length, 0);
  await prisma.order.update({ where: { id: ORDER_ID }, data: { createdAt: new Date(now.getTime() - 31 * 60_000) } });
  const expired = await orders.findExpiredAwaitingPayment(now, new Date(now.getTime() - 30 * 60_000));
  assert.deepEqual(expired.map((order) => order.id), [ORDER_ID]);
});

test("findIdsByUserEmailCreatedBefore filtra pelo e-mail do dono e pela data de criacao", async () => {
  await seedFractionalProduct({ allowsFraction: true, available: 5, reserved: 0.5 });
  const orders = await seedPendingOrder({ quantity: 0.5, expiresAt: null });
  const user = await prisma.user.create({ data: { name: "Demo", email: "demo-it@store.local", passwordHash: "x", role: "USER" } });
  const now = new Date();

  assert.deepEqual(await orders.findIdsByUserEmailCreatedBefore("demo-it@store.local", now), []);
  await prisma.order.update({ where: { id: ORDER_ID }, data: { userId: user.id, createdAt: new Date(now.getTime() - 60_000) } });
  assert.deepEqual(await orders.findIdsByUserEmailCreatedBefore("demo-it@store.local", now), [ORDER_ID]);
  assert.deepEqual(await orders.findIdsByUserEmailCreatedBefore("demo-it@store.local", new Date(now.getTime() - 120_000)), []);
  assert.deepEqual(await orders.findIdsByUserEmailCreatedBefore("outro@store.local", now), []);
  await prisma.user.delete({ where: { id: user.id } });
});

test("pedidos expirados respeitam o prazo do gateway e ignoram pedido pago", async () => {
  await seedFractionalProduct({ allowsFraction: true, available: 5, reserved: 0.5 });
  const now = new Date();
  const orders = await seedPendingOrder({ quantity: 0.5, expiresAt: new Date(now.getTime() - 1000) });
  assert.equal((await orders.findExpiredAwaitingPayment(now, new Date(0))).length, 1);

  await prisma.order.update({ where: { id: ORDER_ID }, data: { status: "PAID" } });
  assert.equal((await orders.findExpiredAwaitingPayment(now, now)).length, 0);
});

test("migration de reconciliacao zera reserva de pedido pago e mantem a de pedido pendente", async () => {
  const sql = await readFile(resolve(process.cwd(), "prisma/migrations/20261128120000_reconcile_reserved_stock/migration.sql"), "utf8");

  await seedFractionalProduct({ allowsFraction: true, available: 5, reserved: 3 });
  await seedPendingOrder({ quantity: 0.5, expiresAt: null });
  await prisma.$executeRawUnsafe(sql);
  let row = await prisma.stock.findUniqueOrThrow({ where: { id: STOCK_ID } });
  assert.equal(row.reservedQuantity.toFixed(3), "0.500");
  assert.equal(row.availableQuantity.toFixed(3), "5.000");

  await prisma.order.update({ where: { id: ORDER_ID }, data: { status: "DELIVERED" } });
  await prisma.$executeRawUnsafe(sql);
  row = await prisma.stock.findUniqueOrThrow({ where: { id: STOCK_ID } });
  assert.equal(row.reservedQuantity.toFixed(3), "0.000");
});
