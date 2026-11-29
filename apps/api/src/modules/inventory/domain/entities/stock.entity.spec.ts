import assert from "node:assert/strict";
import test from "node:test";
import { MeasurementUnit } from "./measurement-unit.entity";
import { Stock } from "./stock.entity";

const STOCK_ID = "20000000-0000-4000-8000-000000000001";
const UNIT = MeasurementUnit.create({ name: "Unidade", abbreviation: "un" });
const PRODUCT_ID = "10000000-0000-4000-8000-000000000001";

test("reserva reduz o saldo disponível e aumenta o reservado", () => {
  const stock = Stock.create({ id: STOCK_ID, productId: PRODUCT_ID, availableQuantity: 3, unit: UNIT });
  stock.reserve(2);
  assert.equal(stock.available, 1);
  assert.equal(stock.reserved, 2);
});

test("estoque rejeita reserva acima do saldo", () => {
  const stock = Stock.create({ id: STOCK_ID, productId: PRODUCT_ID, availableQuantity: 1, unit: UNIT });
  assert.throws(() => stock.reserve(2), /insuficiente/);
});

test("estoque gera UUID e rejeita referencias e saldos invalidos", () => {
  assert.match(Stock.create({ productId: PRODUCT_ID, unit: UNIT }).id, /^[0-9a-f-]{36}$/);
  assert.throws(() => Stock.create({ productId: "produto", availableQuantity: 1, unit: UNIT }), /UUID v4/);
  assert.throws(() => Stock.create({ productId: PRODUCT_ID, reservedQuantity: -1, unit: UNIT }), /nao pode ser negativa/);
});

test("Stock.open cria 0/0 e exige unidade ativa", () => {
  const stock = Stock.open({ productId: PRODUCT_ID, unit: UNIT });
  assert.equal(stock.available, 0);
  assert.equal(stock.reserved, 0);
  const inactive = MeasurementUnit.create({ name: "Velha", abbreviation: "vl", active: false });
  assert.throws(() => Stock.open({ productId: PRODUCT_ID, unit: inactive }), /Unidade de medida inativa/);
  assert.equal(Stock.create({ productId: PRODUCT_ID, unit: inactive }).unit.id, inactive.id);
});

test("changeUnit troca a unidade sem alterar quantidades e bloqueia inativa", () => {
  const stock = Stock.create({ id: STOCK_ID, productId: PRODUCT_ID, availableQuantity: 4, reservedQuantity: 1, unit: UNIT });
  const kg = MeasurementUnit.create({ name: "Quilo", abbreviation: "kg" });
  stock.changeUnit(kg);
  assert.equal(stock.unit.id, kg.id);
  assert.equal(stock.available, 4);
  assert.equal(stock.reserved, 1);
  const inactive = MeasurementUnit.create({ name: "Velha", abbreviation: "vl", active: false });
  assert.throws(() => stock.changeUnit(inactive), /Unidade de medida inativa/);
  stock.changeUnit(kg);
});

const KG = MeasurementUnit.create({ name: "Quilo", abbreviation: "kg", allowsFraction: true });

test("estoque fracionado reserva, libera e ajusta em milesimos sem erro de ponto flutuante", () => {
  const stock = Stock.create({ productId: PRODUCT_ID, availableQuantity: 0.3, unit: KG });
  stock.reserve(0.1);
  stock.reserve(0.2);
  assert.equal(stock.available, 0);
  assert.equal(stock.reserved, 0.3);
  assert.equal(stock.inStock, false);
  stock.release(0.1);
  assert.equal(stock.available, 0.1);
  assert.equal(stock.reserved, 0.2);
  stock.adjustAvailable(2.25);
  assert.equal(stock.available, 2.35);
  stock.adjustAvailable(-0.35);
  assert.equal(stock.available, 2);
  assert.throws(() => stock.adjustAvailable(-2.001), /insuficiente para esta retirada/);
  assert.throws(() => stock.adjustAvailable(0), /diferente de zero/);
  assert.throws(() => stock.adjustAvailable(1.0001), /3 casas decimais/);
  assert.throws(() => stock.release(5), /Nao ha estoque reservado suficiente/);
  assert.throws(() => stock.reserve(0), /maior que zero/);
});

test("estoque em unidade inteira rejeita fracao em reserva, liberacao e ajuste", () => {
  const stock = Stock.create({ productId: PRODUCT_ID, availableQuantity: 5, reservedQuantity: 2, unit: UNIT });
  assert.throws(() => stock.reserve(0.5), /numero inteiro para esta unidade/);
  assert.throws(() => stock.release(1.5), /numero inteiro para esta unidade/);
  assert.throws(() => stock.adjustAvailable(2.5), /numero inteiro para esta unidade/);
  assert.equal(stock.available, 5);
  stock.adjustAvailable(-1);
  assert.equal(stock.available, 4);
});

test("changeUnit para unidade inteira e bloqueado com saldo fracionado", () => {
  const available = Stock.create({ productId: PRODUCT_ID, availableQuantity: 2.5, unit: KG });
  assert.throws(() => available.changeUnit(UNIT), /quantidade fracionada/);
  assert.equal(available.unit.id, KG.id);
  const reserved = Stock.create({ productId: PRODUCT_ID, availableQuantity: 3, reservedQuantity: 0.5, unit: KG });
  assert.throws(() => reserved.changeUnit(UNIT), /quantidade fracionada/);
  const whole = Stock.create({ productId: PRODUCT_ID, availableQuantity: 3, unit: KG });
  whole.changeUnit(UNIT);
  assert.equal(whole.unit.id, UNIT.id);
  const fractional = Stock.create({ productId: PRODUCT_ID, availableQuantity: 2.5, unit: UNIT });
  fractional.changeUnit(KG);
  assert.equal(fractional.available, 2.5);
});

test("inStock e maxPerOrder limitam ao teto do pedido", () => {
  const make = (qty: number, unit = UNIT) => Stock.create({ productId: PRODUCT_ID, availableQuantity: qty, unit });
  assert.equal(make(50).maxPerOrder(), 10);
  assert.equal(make(50).inStock, true);
  assert.equal(make(2.5, KG).maxPerOrder(), 2.5);
  assert.equal(make(0).maxPerOrder(), 0);
  assert.equal(make(0).inStock, false);
  assert.equal(make(3).quantityFor(2).value, 2);
  assert.throws(() => make(3).quantityFor(2.5), /numero inteiro/);
});

test("consume baixa so o reservado e exige reserva suficiente", () => {
  const unit = MeasurementUnit.create({ name: "Quilo", abbreviation: "kg", allowsFraction: true });
  const stock = Stock.create({ productId: "10000000-0000-4000-8000-000000000001", availableQuantity: 5, unit });
  stock.reserve(2.5);
  stock.consume(2);
  assert.equal(stock.available, 2.5);
  assert.equal(stock.reserved, 0.5);
  assert.throws(() => stock.consume(1), /Nao ha estoque reservado suficiente/);
});
