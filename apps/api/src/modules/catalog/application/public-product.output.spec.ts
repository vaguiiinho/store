import assert from "node:assert/strict";
import test from "node:test";
import { MeasurementUnit } from "../../inventory/domain/entities/measurement-unit.entity";
import { Stock } from "../../inventory/domain/entities/stock.entity";
import { Category } from "../domain/entities/category.entity";
import { Product } from "../domain/entities/product.entity";
import { toAdminProductOutput } from "./admin-product.output";
import { toPublicProductOutput } from "./public-product.output";

const PRODUCT_ID = "10000000-0000-4000-8000-000000000001";

function productWith(available: number, unit: MeasurementUnit, withStock = true) {
  return Product.create({
    id: PRODUCT_ID,
    name: "Cafe",
    slug: "cafe",
    description: "Graos",
    priceCents: 4990,
    category: Category.create({ name: "Cafe", slug: "cafe" }),
    stock: withStock ? Stock.create({ productId: PRODUCT_ID, availableQuantity: available, reservedQuantity: 1, unit }) : null
  });
}

test("JSON publico expoe so inStock, maxPerOrder e unidade", () => {
  const kg = MeasurementUnit.create({ name: "Quilo", abbreviation: "kg", allowsFraction: true });
  const un = MeasurementUnit.create({ name: "Unidade", abbreviation: "un" });

  const fractional = toPublicProductOutput(productWith(2.5, kg));
  assert.deepEqual(fractional.stock, { inStock: true, maxPerOrder: 2.5, unit: { abbreviation: "kg", allowsFraction: true } });
  assert.deepEqual(toPublicProductOutput(productWith(50, un)).stock, { inStock: true, maxPerOrder: 10, unit: { abbreviation: "un", allowsFraction: false } });
  assert.deepEqual(toPublicProductOutput(productWith(0, un)).stock, { inStock: false, maxPerOrder: 0, unit: { abbreviation: "un", allowsFraction: false } });
  assert.equal(toPublicProductOutput(productWith(0, un, false)).stock, null);

  const json = JSON.stringify(fractional);
  assert.ok(!/availableQuantity|reservedQuantity/.test(json));
  assert.ok(!("id" in (fractional.stock ?? {})));
});

test("JSON admin mantem quantidades exatas como numeros decimais", () => {
  const kg = MeasurementUnit.create({ name: "Quilo", abbreviation: "kg", allowsFraction: true });
  const output = toAdminProductOutput(productWith(12.5, kg));
  assert.equal(output.stock?.availableQuantity, 12.5);
  assert.equal(output.stock?.reservedQuantity, 1);
  assert.equal(output.stock?.unit.allowsFraction, true);
});
