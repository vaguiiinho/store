import assert from "node:assert/strict";
import test from "node:test";
import { EntityId } from "./entity-id.value-object";
import { Money } from "./money.value-object";
import { Quantity } from "./quantity.value-object";
import { RequiredText } from "./required-text.value-object";
import { ShortName } from "./short-name.value-object";
import { Slug } from "./slug.value-object";

test("ShortName normaliza espacos e valida tamanho", () => {
  assert.equal(ShortName.create("  Cafe   em   graos ", "Nome da categoria").value, "Cafe em graos");
  assert.throws(() => ShortName.create("   ", "Nome da categoria"), /Nome da categoria e obrigatorio\./);
  assert.throws(() => ShortName.create("a".repeat(61), "Nome"), /Nome deve ter no maximo 60 caracteres\./);
  assert.equal(ShortName.create("a".repeat(60)).value.length, 60);
  assert.ok(ShortName.create("A  b").equals(ShortName.create("A b")));
  assert.ok(!ShortName.create("A").equals(ShortName.create("a")));
});

test("equals de EntityId, Slug e RequiredText compara o valor normalizado", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  assert.ok(EntityId.create(id).equals(EntityId.create(id.toUpperCase())));
  assert.ok(!EntityId.create(id).equals(EntityId.create()));
  assert.ok(Slug.create("Cafe").equals(Slug.create("cafe")));
  assert.ok(!Slug.create("cafe").equals(Slug.create("cha")));
  assert.ok(RequiredText.create(" x ", "Campo").equals(RequiredText.create("x", "Campo")));
});

test("Quantity valida casas decimais, sinal, limite e regra de inteiro", () => {
  const free = { allowsFraction: true };
  assert.equal(Quantity.create(0.3, free).milli, 300);
  assert.equal(Quantity.fromMilli(100).add(Quantity.fromMilli(200)).value, 0.3);
  assert.equal(Quantity.create(12.345, free).milli, 12345);
  assert.equal(Quantity.create(999999999.999, free).milli, 999_999_999_999);
  assert.throws(() => Quantity.create(1.2345, free), /3 casas decimais/);
  assert.throws(() => Quantity.create(0.1 + 0.2, free), /3 casas decimais/);
  assert.throws(() => Quantity.create(1e-7, free), /3 casas decimais/);
  assert.throws(() => Quantity.create(-1, free), /nao pode ser negativa/);
  assert.throws(() => Quantity.create(Number.NaN, free), /numero valido/);
  assert.throws(() => Quantity.create(Number.POSITIVE_INFINITY, free), /numero valido/);
  assert.throws(() => Quantity.create(1e12, free), /excede o limite/);
  assert.throws(() => Quantity.create(1.5, { allowsFraction: false }), /numero inteiro para esta unidade/);
  assert.equal(Quantity.create(3, { allowsFraction: false }).milli, 3000);
  assert.throws(() => Quantity.positive(0, free), /maior que zero/);
  assert.throws(() => Quantity.positive(0, { allowsFraction: true, field: "Reserva" }), /Reserva deve ser maior que zero/);
  assert.equal(Quantity.create(0, free).milli, 0);
});

test("Quantity converte de/para string decimal e compara em milli", () => {
  assert.equal(Quantity.fromDecimalString("12.500").value, 12.5);
  assert.equal(Quantity.fromDecimalString("7").milli, 7000);
  assert.equal(Quantity.fromDecimalString("0.5").milli, 500);
  assert.throws(() => Quantity.fromDecimalString("1.2345"), /invalida/);
  assert.throws(() => Quantity.fromDecimalString("-1.000"), /invalida/);
  assert.equal(Quantity.fromMilli(500).toDecimalString(), "0.500");
  assert.equal(Quantity.fromMilli(12345).toDecimalString(), "12.345");
  assert.equal(Quantity.zero().toDecimalString(), "0.000");
  const a = Quantity.fromMilli(1500);
  const b = Quantity.fromMilli(500);
  assert.equal(a.subtract(b).milli, 1000);
  assert.throws(() => b.subtract(a), /negativa/);
  assert.equal(a.compare(b), 1);
  assert.equal(b.compare(a), -1);
  assert.equal(a.compare(Quantity.fromMilli(1500)), 0);
  assert.ok(a.equals(Quantity.fromMilli(1500)));
  assert.equal(a.min(b).milli, 500);
  assert.ok(!a.isInteger);
  assert.ok(Quantity.fromMilli(2000).isInteger);
  assert.throws(() => Quantity.fromMilli(1.5), /negativa/);
  assert.throws(() => Quantity.fromMilli(999_999_999_999).add(Quantity.fromMilli(1)), /excede o limite/);
});

test("Money.multiplyByQuantity arredonda meio para cima por item", () => {
  const q = (v: number) => Quantity.create(v, { allowsFraction: true });
  assert.equal(Money.create(4990).multiplyByQuantity(q(0.5)).cents, 2495);
  assert.equal(Money.create(999).multiplyByQuantity(q(0.333)).cents, 333);
  assert.equal(Money.create(1001).multiplyByQuantity(q(0.5)).cents, 501);
  assert.equal(Money.create(1999).multiplyByQuantity(q(3)).cents, 5997);
  assert.equal(Money.create(1999).multiplyByQuantity(Quantity.zero()).cents, 0);
  assert.throws(() => Money.create(2 ** 40).multiplyByQuantity(q(1000000)), /excede o limite/);
  assert.throws(() => Money.create(1.5), /centavos/);
});
