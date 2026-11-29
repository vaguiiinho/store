import assert from "node:assert/strict";
import test from "node:test";
import { Address } from "./address.entity";
import { Order, OrderStatus } from "./order.entity";
import { OrderItem } from "./order-item.entity";
import { Customer } from "./customer.entity";
import { Payment, PaymentMethod } from "./payment.entity";
import { DEFAULT_RESERVATION_TTL_MINUTES, reservationExpiresAt, reservationTtlMinutes } from "../reservation-policy";

const ORDER_ID = "40000000-0000-4000-8000-000000000001";
const ADDRESS_ID = "50000000-0000-4000-8000-000000000001";
const ITEM_ID = "60000000-0000-4000-8000-000000000001";
const PRODUCT_ID = "10000000-0000-4000-8000-000000000001";

function createOrder() {
  return Order.create({
    id: ORDER_ID,
    number: "ORD-1",
    shippingCents: 1500,
    shippingAddress: Address.create({ id: ADDRESS_ID, cep: "01001-000", street: "Rua A", number: "1", district: "Centro", city: "Sao Paulo", state: "SP" })
  });
}

test("pedido recalcula totais e não aceita item duplicado", () => {
  const order = createOrder();
  const item = OrderItem.create({ id: ITEM_ID, productId: PRODUCT_ID, productName: "Produto", quantity: 2, unitPriceCents: 1000, unitAbbreviation: "un" });
  order.addItem(item);
  assert.equal(order.subtotalCents, 2000);
  assert.equal(order.totalCents, 3500);
  assert.throws(() => order.addItem(item), /so pode aparecer uma vez/);
});

test("endereco normaliza CEP e valida UF", () => {
  const address = Address.create({ cep: "01001-000", street: "Rua A", number: "1", district: "Centro", city: "Sao Paulo", state: "sp" });
  assert.equal(address.cep, "01001000");
  assert.equal(address.state, "SP");
  assert.throws(() => Address.create({ cep: "123", street: "Rua A", number: "1", district: "Centro", city: "Sao Paulo", state: "SP" }), /8 digitos/);
});

test("cliente normaliza contato e rejeita dados invalidos", () => {
  const customer = Customer.create({ name: " Maria ", phone: "(11) 99999-9999", email: " MARIA@EXAMPLE.COM " });
  assert.equal(customer.phone, "11999999999");
  assert.equal(customer.email, "maria@example.com");
  assert.throws(() => Customer.create({ name: "Maria", phone: "123", email: "invalido" }), /Telefone/);
});

test("item e pagamento validam quantidade, dinheiro e referencias", () => {
  assert.throws(() => OrderItem.create({ productId: PRODUCT_ID, productName: "Produto", quantity: 0, unitPriceCents: 1, unitAbbreviation: "un" }), /maior que zero/);
  assert.throws(() => Payment.create({ orderId: ORDER_ID, method: PaymentMethod.PIX, amountCents: -1 }), /negativo/);
  const payment = Payment.create({ orderId: ORDER_ID, method: PaymentMethod.PIX, amountCents: 3500, instructions: [" Copie o codigo ", ""] });
  assert.equal(payment.instructions[0], "Copie o codigo");
  assert.equal(payment.instructions.length, 1);
});

test("pedido pago não pode ser cancelado pelo fluxo de expiração", () => {
  const order = createOrder();
  order.markPaid();
  assert.equal(order.status, OrderStatus.PAID);
  assert.throws(() => order.cancel(), /nao pode ser cancelado/);
});

test("item fracionado arredonda o total por item e o subtotal soma os itens arredondados", () => {
  const order = createOrder();
  order.addItem(OrderItem.create({ productId: PRODUCT_ID, productName: "Cafe", quantity: 0.5, unitPriceCents: 4990, unitAbbreviation: "kg" }));
  order.addItem(OrderItem.create({ productName: "Cha", productId: "10000000-0000-4000-8000-000000000002", quantity: 0.333, unitPriceCents: 999, unitAbbreviation: "kg" }));
  assert.deepEqual(order.items.map((item) => item.totalCents), [2495, 333]);
  assert.equal(order.subtotalCents, 2828);
  assert.equal(order.items[0].quantity, 0.5);
  assert.equal(order.items[0].unitAbbreviation, "kg");
});

test("item rejeita mais de 3 casas, quantidade negativa e sigla vazia", () => {
  const base = { productId: PRODUCT_ID, productName: "Produto", unitPriceCents: 1, unitAbbreviation: "kg" };
  assert.throws(() => OrderItem.create({ ...base, quantity: 1.2345 }), /3 casas decimais/);
  assert.throws(() => OrderItem.create({ ...base, quantity: -1 }), /negativa/);
  assert.throws(() => OrderItem.create({ ...base, quantity: 1, unitAbbreviation: " " }), /obrigatorio/);
});

test("changeStatus devolve o efeito no estoque e bloqueia reabertura", () => {
  const make = () => {
    const order = Order.create({
      id: "40000000-0000-4000-8000-000000000009",
      number: "ORD-ST-1",
      shippingAddress: Address.create({ cep: "01001000", street: "Rua A", number: "1", district: "Centro", city: "Sao Paulo", state: "SP" })
    });
    order.markAwaitingPayment();
    return order;
  };

  const paid = make();
  assert.equal(paid.holdsReservation, true);
  assert.equal(paid.changeStatus(OrderStatus.PAID), "consume");
  assert.equal(paid.holdsReservation, false);
  assert.equal(paid.changeStatus(OrderStatus.SHIPPED), "none");
  assert.equal(paid.changeStatus(OrderStatus.SHIPPED), "none");
  assert.throws(() => paid.changeStatus(OrderStatus.AWAITING_PAYMENT), /nao pode voltar a aguardar pagamento/);

  const cancelled = make();
  assert.equal(cancelled.changeStatus(OrderStatus.CANCELLED), "release");
  assert.throws(() => cancelled.changeStatus(OrderStatus.PAID), /nao pode ser reaberto/);
});

test("politica de reserva valida TTL e calcula o vencimento", () => {
  assert.equal(reservationTtlMinutes(undefined), DEFAULT_RESERVATION_TTL_MINUTES);
  assert.equal(reservationTtlMinutes("15"), 15);
  for (const raw of ["0", "-5", "1.5", "abc", 99999]) assert.throws(() => reservationTtlMinutes(raw), /TTL de reserva invalido/);
  assert.equal(reservationExpiresAt(new Date("2026-11-28T12:00:00Z"), 30).toISOString(), "2026-11-28T12:30:00.000Z");
});
