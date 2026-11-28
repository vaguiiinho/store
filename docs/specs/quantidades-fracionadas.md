# Spec — Quantidades fracionadas e exposição pública de estoque

Fluxo: Completo (regra de domínio + migração + contrato público + UI). Modelo: principal (sem fallback).
Status: arquitetura validada (2026-11-16). Schema, migração e seeds já aplicados na branch; ADR: `docs/adr/0002-quantidades-decimais.md`. Perguntas Q1–Q4 resolvidas com os padrões (§12).
Origem: follow-ups 6 e 7 de `docs/runs/estoque-unidades-categorias.md`. Branch: `fix/followups-estoque`.

## 1. Objetivo

1. **Quantidades fracionadas (follow-up 7).** A `MeasurementUnit` passa a ter `allowsFraction` (gerido pelo ADMIN; `un` = `false`). Estoque, reservas, carrinho e itens de pedido aceitam até **3 casas decimais**, mas só quando a unidade do estoque do produto permite. Caso contrário, a quantidade continua inteira. O preço continua sendo **por unidade** (`priceCents` por kg, por L...).
2. **Estoque público reduzido (follow-up 6).** O JSON público de produto deixa de expor `availableQuantity`/`reservedQuantity` e passa a expor `stock: { inStock, maxPerOrder, unit: { abbreviation, allowsFraction } }`. As rotas admin continuam com as quantidades exatas.

Fora de escopo: conversão entre unidades; passo de venda configurável por unidade (ex.: múltiplos de 0,25 kg, ver Q2); módulo `cart` da API (só domínio, sem uso: o carrinho é `localStorage`; continua inteiro); remoção de `Variant`; adapter real do Mercado Pago.

## 2. Decisões

| # | Decisão |
|---|---|
| D1 | **Armazenamento: `DECIMAL(12,3)` no Postgres; inteiros em milésimos (`milli`) no domínio; `number` decimal no JSON.** Motivos: (a) a migração só muda o tipo da coluna (`USING col::DECIMAL(12,3)`), os valores e os nomes não mudam e não há multiplicação por 1000 (nada de colunas com significado trocado em SQL, relatórios e seeds); (b) `NUMERIC` é exato e o `increment`/`decrement`/`gte` atômicos continuam no banco; (c) o teto de 999.999.999,999 é suficiente e não tem o risco de estourar `INT` (×1000 limitaria a 2.147.483 unidades). O custo (`Prisma.Decimal` no client) fica preso nos repositórios: eles leem com `.toFixed(3)` → `Quantity.fromDecimalString` e gravam com `quantity.toDecimalString()` (string; o Prisma aceita string em `Decimal`). O domínio **nunca** faz conta em ponto flutuante: soma, subtração, comparação e multiplicação por preço usam `milli` (inteiros seguros). Inteiros em milli no banco foram rejeitados pelos motivos (a) e (c). |
| D2 | **Total do item = `roundHalfUp(priceCents × milli / 1000)`**, calculado no domínio (`Money.multiplyByQuantity`, usado em `OrderItem.totalCents`). Fórmula inteira: `Math.floor((priceCents * milli + 500) / 1000)` (operandos ≥ 0). O arredondamento é **por item**; subtotal = soma dos itens já arredondados. Limite seguro: `priceCents ≤ 2^31` e `milli ≤ 10.000` (D4) → produto < 2,2·10^13, abaixo de `Number.MAX_SAFE_INTEGER`. A web replica a fórmula só para exibir; o servidor é a autoridade. |
| D3 | **Regra de precisão:** a quantidade é > 0 (≥ 0 no estoque), finita e tem no máximo 3 casas. Se a unidade **não** permite fração, `milli % 1000 === 0`. A regra vale em `reserve`, `release`, `adjustAvailable` e na criação de pedido. A reconstituição (`Stock.create`, `OrderItem` lido do banco) valida só ≥ 0 e 3 casas (assim como a unidade inativa é aceita). |
| D4 | **`MAX_QUANTITY_PER_ORDER = 10`** (na unidade do estoque: 10 un, 10 kg), em `inventory/domain/stock-limits.ts`. `maxPerOrder = min(available, 10)`, calculado por `Stock.maxPerOrder()`. **O servidor também impõe o teto**: em `create-order`, a quantidade somada por produto acima de 10 → 400 (sem isso o teto do carrinho seria contornável; ver Q1). O estoque real continua sendo validado atomicamente na reserva. |
| D5 | **Troca de unidade para não fracionada** (`change-stock-unit`) é bloqueada se `available` ou `reserved` não forem inteiros. **Desligar `allowsFraction` numa unidade** (`update-measurement-unit`) é bloqueado se algum estoque dela tiver quantidade fracionada. As duas regras ficam no domínio (`Stock.changeUnit`, `MeasurementUnit.disallowFraction(fractionalStocks)`), e a de troca de unidade é reforçada por um `UPDATE` condicional no banco (§4). |
| D6 | **Snapshot da sigla no pedido:** `OrderItem.unitAbbreviation` (`TEXT NOT NULL`, **sem default**: o repositório é obrigado a gravá-lo e o typecheck acusa o esquecimento), gravado na criação do pedido. É necessário para exibir "0,5 kg" no pedido. Linhas antigas recebem a sigla atual da unidade do `Stock` do produto no backfill (`'un'` se não houver `Stock`). Fecha parcialmente o risco "unidade sem snapshot" da spec anterior. |
| D7 | **Unidades existentes nascem com `allowsFraction = false`**, inclusive as que o admin já criou (ex.: `kg`). O admin liga o flag em `/admin/unidades`. Não há heurística por sigla. |
| D8 | `stock: null` continua possível no contrato público (fallback defensivo; o invariante é que todo produto tem `Stock`). A web trata `null` como indisponível. |
| D9 | **Guarda de fração no banco via filtro de relação do Prisma (validado).** `stock.updateMany({ where: { id, availableQuantity: { gte }, unit: { is: { allowsFraction: true } } } })` gera **um único** `UPDATE "Stock" ... WHERE "id" = $1 AND "availableQuantity" >= $2 AND EXISTS (SELECT ... FROM "MeasurementUnit" t0 WHERE t0."allowsFraction" = true AND "Stock"."unitId" = t0."id")` (verificado com log de queries no Prisma 6.19 + Postgres 16: `count = 0` com a unidade sem fração, `1` com fração). Continua atômico; não precisa de SQL raw nem de `FOR UPDATE`. Valores Decimal vão como string (`quantity.toDecimalString()`). |

## 3. Impacto por camada

| Camada | `shared` | `inventory` | `catalog` | `orders` / `payments` |
|---|---|---|---|---|
| domain | **Novo** VO `Quantity` (substitui e remove `NonNegativeQuantity`). `Money.multiplyByQuantity(q)`. | `MeasurementUnit.allowsFraction` + `allowFraction()` / `disallowFraction(fractionalStockCount)`. `Stock`: quantidades como `Quantity`; `quantityFor(value)`; `reserve/release/adjustAvailable(number)` com a regra D3; `changeUnit` com a regra D5; `inStock`, `maxPerOrder()`. **Novo** `stock-limits.ts` (`MAX_QUANTITY_PER_ORDER`). Portas: `StockRepository.reserve/release(…, quantity: Quantity, tx?)`, `changeUnit(stockId, unitId, requireIntegerQuantities)`; `MeasurementUnitRepository.countFractionalStocks(unitId)`. | — | `OrderItem.quantity: Quantity`, `unitAbbreviation`, `totalCents` via `Money.multiplyByQuantity`. `PaymentGatewayItem` ganha `unitAbbreviation` e `totalCents` (`quantity` continua `number`). |
| application | — | `create/update/list-measurement-units` (+`allowsFraction`), `change-stock-unit` (erro novo), `unit.output.ts` (+`allowsFraction`). | **Novo** mapper puro `public-product.output.ts`. `admin-product.output.ts`: as quantidades viram `number` decimal. `AdjustProductStockUseCase` (legado): `delta` decimal (a regra fica no domínio). | `create-order`: soma por produto em milli, valida a regra D3 e o teto D4, snapshot da sigla. `delete-order`, `expire-stock-reservations`, `handle-payment-webhook`: passam `item.quantity` (`Quantity`) para `release`. |
| infrastructure | — | `PrismaStockRepository`: conversão Decimal ↔ `Quantity`; `reserve`/`adjustAvailable` com guarda de fração no `where` (`unit: { is: { allowsFraction: true } }` só quando a quantidade não é inteira, D9); `release` sem guarda de fração (devolve o que foi reservado); `changeUnit` com `$executeRaw` condicional. `PrismaMeasurementUnitRepository`: `allowsFraction` e `countFractionalStocks` (SQL raw com `trunc`). Schema, migração e seeds (**feitos**). | `PrismaProductRepository`: mapeia o Decimal do `Stock` incluído. | `PrismaOrderRepository`: `quantity` Decimal ↔ `Quantity`; `unitAbbreviation`. |
| presentation | — | DTOs de unidade (`allowsFraction`). | `CatalogController` usa `toPublicProductOutput`. `AdjustStockDto`: `@IsNumber({ maxDecimalPlaces: 3 })`. | `CreateOrderItemDto.quantity`: `@IsNumber({ maxDecimalPlaces: 3, allowNaN: false, allowInfinity: false }) @IsPositive()`. Serializer de pedido: `quantity` decimal + `unitAbbreviation`. |

Os use cases do padrão novo continuam sem `@nestjs/*`/`@prisma/client`. Os legados (`create-order`, `AdjustProductStock`...) são ajustados no lugar, sem migrar de padrão.

**Dívida existente (não ampliar):** a porta `inventory/domain/repositories/stock.repository.ts` importa `Prisma.TransactionClient` de `@prisma/client` (viola a pureza do domínio). Esta feature só troca `quantity: number` → `Quantity`; não adicionar outros tipos do Prisma às portas. Follow-up: substituir por um tipo opaco `TransactionContext` declarado no domínio/aplicação.

## 4. Schema e migração

`schema.prisma`:
```prisma
model MeasurementUnit { /* ... */ allowsFraction Boolean @default(false) }
model Stock     { /* ... */ availableQuantity Decimal @default(0) @db.Decimal(12, 3)
                            reservedQuantity  Decimal @default(0) @db.Decimal(12, 3) }
model OrderItem { /* ... */ quantity Decimal @db.Decimal(12, 3)
                            unitAbbreviation String }   // sem default (D6)
```
`CartItem.quantity` não muda (fora de escopo).

Feito: `apps/api/prisma/schema.prisma`, `npm run db:generate` executado. `prisma migrate diff` (banco migrado → schema) só mostra o drift pré-existente de `DROP DEFAULT` nos `id`.

Migração **escrita à mão** (feita) `apps/api/prisma/migrations/20261116120000_fractional_quantities/migration.sql`. Não usar `prisma migrate dev`: o drift pré-existente de `DEFAULT gen_random_uuid()` e do índice `lower(abbreviation)` faria o Prisma propor removê-los. Todos os passos toleram reexecução:
1. `ALTER TABLE "MeasurementUnit" ADD COLUMN IF NOT EXISTS "allowsFraction" BOOLEAN NOT NULL DEFAULT false;`
2. Num bloco `DO`, **só se a coluna ainda for `integer`** (`information_schema.columns`): `Stock.availableQuantity`/`reservedQuantity` → `DROP DEFAULT`, `TYPE DECIMAL(12,3) USING col::DECIMAL(12,3)`, `SET DEFAULT 0`.
3. Mesmo bloco: `OrderItem.quantity` → `DECIMAL(12,3)`.
4. `ADD COLUMN IF NOT EXISTS "unitAbbreviation" TEXT` (nula) → backfill `WHERE "unitAbbreviation" IS NULL` com `COALESCE((SELECT mu.abbreviation FROM "Stock" s JOIN "MeasurementUnit" mu ... WHERE s."productId" = oi."productId"), 'un')` → `SET NOT NULL`. O join é só por `productId` (`Stock.productId` é `UNIQUE`; um `Stock` legado pode ter `variantId` preenchido). O backfill por `IS NULL` não reescreve snapshots em reexecução (o filtro `= 'un'` da versão anterior da spec reescreveria).

Nenhum valor numérico muda; `totalCents` histórico não é recalculado.

**Validação executada** (Postgres 16 descartável na porta 55432, removido ao final): (a) banco vazio: `prisma migrate deploy` de todas as migrações → OK; (b) banco com dados das migrações anteriores (unidades `un`/`kg`, 2 estoques com reserva, 1 pedido com 3 itens, um deles de produto sem `Stock`): somas antes `31|5` e `9|14980` (quantidade|totalCents), depois `31.000|5.000` e `9.000|14980`; siglas `un`/`kg`/`un` (fallback); todas as unidades `allowsFraction = false`; reexecução manual da migração → OK sem alterações.

**Guarda de troca de unidade** (`PrismaStockRepository.changeUnit`), SQL raw justificado por concorrência:
```sql
UPDATE "Stock" SET "unitId" = $2, "updatedAt" = now()
WHERE "id" = $1 AND (NOT $3 OR ("availableQuantity" = trunc("availableQuantity") AND "reservedQuantity" = trunc("reservedQuantity")))
```
0 linhas → distinguir com um `findUnique`: estoque inexistente → `"Estoque nao encontrado."`; senão → `DomainError` com a mensagem de D5. A FK de `unitId` continua mapeada (`P2003`/código `23503` no raw → `"Unidade nao encontrada."`). `countFractionalStocks`: `SELECT count(*)::int AS "count" FROM "Stock" WHERE "unitId" = $1 AND ("availableQuantity" <> trunc("availableQuantity") OR "reservedQuantity" <> trunc("reservedQuantity"))` (o `::int` evita `bigint` no retorno do `$queryRaw`). Use `Prisma.sql`/template tags (nunca `$queryRawUnsafe`).

Seeds (**feitos**: `seed-data.js`, `catalog.seed-data.ts`, `seed.js`, `catalog.seed.ts`, `reset-demo-data.js`): `un` com `allowsFraction: false`; nova unidade `Quilograma`/`kg` com `allowsFraction: true` (`KG_UNIT_ID = 00000000-0000-4000-8000-000000000102`) e o produto demo `cafe-especial-graos-granel` (R$ 129,90/kg, estoque 12,5 kg). `ensureUnit` reaproveita uma unidade de mesma sigla sem caso criada pelo admin com outro id (evita violar a unicidade da sigla) e só **liga** `allowsFraction` se o seed precisar (ligar nunca invalida dados); nome, sigla e `active` não são sobrescritos. `reset-demo-data.js` preserva `un` e `kg` (ids fixos). Validado: `seed.js` 2× e `reset-demo-data.js` no banco descartável.

## 5. Value Objects e entidades

| VO | Arquivo | Regra |
|---|---|---|
| `Quantity` | `shared/domain/value-objects/quantity.value-object.ts` | Guarda `milli: number` (inteiro seguro). `create(value, { allowsFraction, field = "Quantidade" })`: precisa ser finito e ≥ 0 (`"{field} nao pode ser negativa."`); as casas são contadas na **representação decimal mínima do JS** (`String(value)`, que faz ida e volta exata): notação `e` ou mais de 3 dígitos após o ponto → `"{field} deve ter no maximo 3 casas decimais."`; `milli` é montado a partir dos dígitos (`inteiro * 1000 + fração.padEnd(3, "0")`), sem `value * 1000` (a tolerância fixa `1e-6` da versão anterior falha perto do teto, onde o erro de `value * 1000` passa de `1e-4`). Consequência: `0.1 + 0.2` vindo do cliente (`0.30000000000000004`) é rejeitado; a web manda `0.3` porque soma em milli; `milli ≤ 999_999_999_999` (`"{field} excede o limite."`); se `!allowsFraction && milli % 1000 !== 0` → `"{field} deve ser um numero inteiro para esta unidade."`. `positive(value, opts)` faz o mesmo e exige > 0 (`"{field} deve ser maior que zero."`). `fromMilli(n)`, `fromDecimalString("12.500")` (parse sem float, para o infra), `zero()`. Getters: `milli`, `value` (`milli / 1000`), `isInteger`. Métodos: `add`, `subtract` (resultado < 0 → `DomainError`), `compare`, `min`, `equals`, `toDecimalString()` (`"0.500"`). |
| `Money` | existente | Ganha `multiplyByQuantity(q: Quantity): Money` (D2). O `multiply(number)` atual **sai** (sem uso em `src/`). `Money` importa `Quantity` (ambos em `shared/domain`). |

Entidades:
- `MeasurementUnit.create({ ..., allowsFraction? = false })`; `allowFraction()`; `disallowFraction(fractionalStockCount: number)` lança `"Ha estoques com quantidade fracionada nesta unidade. Ajuste-os antes de desativar fracoes."` se a contagem for > 0.
- `Stock`: `StockProps.availableQuantity`/`reservedQuantity` aceitam `Quantity | number` (`number` passa por `Quantity.create(v, { allowsFraction: true })`; a infra passa `Quantity.fromDecimalString(decimal.toFixed(3))`). `available`/`reserved` continuam devolvendo `number` (decimal) para os mappers; novos `availableQuantity`/`reservedQuantity: Quantity`. `quantityFor(value, field)` = `Quantity.positive(value, { allowsFraction: unit.allowsFraction })`. `reserve(q)`, `release(q)` e `adjustAvailable(delta)` (`delta ≠ 0`; o módulo valida por `quantityFor`; sinal aplicado em milli; erros atuais preservados). `changeUnit(unit)`: se `!unit.allowsFraction` e `available` ou `reserved` não forem inteiros → `"Estoque possui quantidade fracionada. Ajuste para um valor inteiro antes de trocar para esta unidade."`. `inStock` = `available > 0`; `maxPerOrder()` = `min(available, MAX_QUANTITY_PER_ORDER)` como `number`.
- `OrderItem.create({ ..., quantity: number | Quantity, unitAbbreviation: string })`: `unitAbbreviation` **obrigatório** (`RequiredText`; sem default, como no banco — D6; `orders` não importa o VO `UnitAbbreviation` de `inventory`); `Quantity.positive(quantity, { allowsFraction: true })` (o vínculo com a unidade é validado em `create-order`); `totalCents = Money.create(unitPriceCents).multiplyByQuantity(quantity).cents`, recalculado na leitura (determinístico; para linhas antigas, inteiras, dá o mesmo valor gravado). Expõe `quantity: number` (decimal) e `quantityValue: Quantity`.

## 6. Use Cases

Tipos compartilhados:
```ts
type UnitOutput = { id: string; name: string; abbreviation: string; active: boolean; allowsFraction: boolean };
// catalog/application/public-product.output.ts (+ toPublicProductOutput(product), função pura)
type PublicProductOutput = { id: string; name: string; slug: string; description: string; priceCents: number;
  images: string[]; active: boolean; category: { id: string; name: string; slug: string };
  variants: Array<{ id: string; name: string; value: string; sku: string | null; active: boolean }>;
  stock: { inStock: boolean; maxPerOrder: number; unit: { abbreviation: string; allowsFraction: boolean } } | null };
// AdminProductOutput.stock: { id; availableQuantity: number; reservedQuantity: number; unit: UnitOutput } | null  (números decimais, ex.: 12.5)
```

| Arquivo | Input | Output | `execute()` / erros |
|---|---|---|---|
| `inventory/.../create-measurement-unit.use-case.ts` | `name, abbreviation, allowsFraction?: boolean` | `UnitOutput` | Como hoje; `allowsFraction` padrão `false`. |
| `inventory/.../update-measurement-unit.use-case.ts` | `unitId, name, abbreviation, active: boolean, allowsFraction?: boolean` | `UnitOutput` | Como hoje. `allowsFraction === true` → `allowFraction()`. `false` com o flag hoje `true` → `disallowFraction(await units.countFractionalStocks(id))` (D5). Ausente → mantém. |
| `inventory/.../list-measurement-units.use-case.ts` | `{}` | `Array<UnitOutput & { stockCount }>` | + `allowsFraction`. |
| `inventory/.../change-stock-unit.use-case.ts` | `productId, unitId` | `ChangeStockUnitOutput` (`unit` com `allowsFraction`) | `stock.changeUnit(unit)` (D5) e depois `stocks.changeUnit(stock.id, unit.id, !unit.allowsFraction)`. O repositório relança a mesma mensagem se a guarda do banco falhar. |
| `catalog/application/adjust-product-stock.use-case.ts` (legado) | `productId, delta: number` | `Product \| null` | Sem mudança de fluxo. `adjustAvailable` no repositório valida pelo domínio (`"Ajuste de estoque deve ser diferente de zero."`, inteiro/3 casas por unidade) e aplica `increment: delta.toDecimalString()` com guarda `gte` e, se fracionado, `unit.allowsFraction`. |
| `orders/application/create-order.use-case.ts` (legado) | `items[].quantity: number` (decimal) | `Order` | 1) Cada quantidade → `Quantity.positive(q, { allowsFraction: true })` (rejeita ≤ 0 e > 3 casas: `"A quantidade de cada item deve ser maior que zero e ter no maximo 3 casas decimais."`). 2) Agrupa por `slug:variantId` **somando milli**. 3) Por produto: sem `stock` → `"Produto indisponivel: {slug}"`; `!unit.allowsFraction && !isInteger` → `"A quantidade de {slug} deve ser um numero inteiro."`; `> MAX_QUANTITY_PER_ORDER` → `"Quantidade maxima por pedido para {slug} e 10."`. 4) `OrderItem` com `unitAbbreviation = stock.unit.abbreviation`. 5) `reserve(…, quantity: Quantity, tx)`; a falha atômica continua `"Estoque insuficiente para reserva."`. |
| `delete-order`, `expire-stock-reservations.service`, `handle-payment-webhook` | — | — | Passam `item.quantityValue` para `release`. Sem mudança de regra. |

Portas:
- `StockRepository.reserve(productId, variantId, quantity: Quantity, tx?)` e `release(...)` com o mesmo tipo. `changeUnit(stockId, unitId, requireIntegerQuantities: boolean): Promise<void>`. `adjustAvailable(productId, variantId, delta: number)` não muda de assinatura (a infra converte com `stock.quantityFor(Math.abs(delta))` e aplica o sinal em milli).
- `MeasurementUnitRepository.countFractionalStocks(unitId): Promise<number>`.
- `PaymentGatewayItem` (`payments/domain/payment-gateway.ts`): `{ productId; productName; quantity: number /* decimal */; unitAbbreviation: string; unitPriceCents: number; totalCents: number; variantId }`. `create-order` preenche `totalCents = item.totalCents`. O adapter Mercado Pago (hoje um stub sem mapeamento de itens) e o mock não mudam; a regra de §10 vale quando o adapter real for escrito.

Saídas JSON (todas primitivas, nada de `Quantity`/`Prisma.Decimal`): quantidades são `number` decimal = `Quantity.value` (`milli / 1000`, exato para exibição até 3 casas). Admin: `availableQuantity`/`reservedQuantity`/`unit.allowsFraction`. Público: só `inStock`/`maxPerOrder`/`unit.{abbreviation, allowsFraction}`. Pedidos: `items[].quantity` + `items[].unitAbbreviation`.

## 7. API

| Rota | Mudança |
|---|---|
| `GET products`, `GET products/:slug` (públicas) | `stock` = `{ inStock, maxPerOrder, unit: { abbreviation, allowsFraction } } \| null`. **Saem** `stock.id`, `availableQuantity`, `reservedQuantity`, `unit.id` e `unit.name`. Exemplo: `{ "inStock": true, "maxPerOrder": 2.5, "unit": { "abbreviation": "kg", "allowsFraction": true } }`. |
| `GET/POST admin/measurement-units`, `PATCH admin/measurement-units/:id` | Respostas com `allowsFraction`. Body: `allowsFraction?: boolean` (`@IsOptional() @IsBoolean()`) no POST e no PATCH. |
| `PATCH admin/products/:id/stock/unit` | 400 com a mensagem de D5 se o estoque for fracionado e a unidade nova não for. |
| `PATCH admin/products/:id/stock` | `delta`: `@IsNumber({ maxDecimalPlaces: 3, allowNaN: false, allowInfinity: false }) @NotEquals(0)`. Fração em unidade inteira → 400 (domínio). |
| `GET admin/products*` | Inalterado no formato; `availableQuantity`/`reservedQuantity` podem ser decimais; `stock.unit.allowsFraction`. |
| `POST orders` | `items[].quantity` decimal (DTO acima). Regras de §6. |
| Pedidos (`GET orders`, `orders/number/:n`, `admin/orders*`) | `items[].quantity` decimal + `items[].unitAbbreviation`. |

## 8. Web (`apps/web`)

**Tipos e serviços** (`src/services/storefront-api.ts`, `lib/storefront-content.ts`)
- Separar os tipos: `ApiPublicStock = { inStock; maxPerOrder; unit: { abbreviation; allowsFraction } } | null` e `ApiPublicProduct` (usado por `/products*`); `ApiAdminProduct` mantém `ApiStock` exato, com `unit.allowsFraction`. `getAdminProducts`/`getAdminProduct`/mutações admin passam a usar `ApiAdminProduct`. `AdminUnit`/`ApiUnit` + `allowsFraction`; `AdminUnitInput` + `allowsFraction`. `ApiOrder.items[]` + `unitAbbreviation`.
- `FeaturedProduct.stock` = `ApiPublicStock`. `toFeaturedProduct`: `note` a partir de `inStock`.

**Utilitários novos** (`lib/quantity.ts`, puro): `QUANTITY_STEP_FRACTION = 0.1`; `toMilli`/`fromMilli`; `stepFor(allowsFraction)` (0,1 ou 1); `clampQuantity(q, max, allowsFraction)` (arredonda para 3 casas, ou para inteiro, e limita a `[0, max]`); `lineTotalCents(priceCents, q)` = fórmula D2 em milli; `formatQuantity(q, abbreviation)` → `Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 })` + sigla (`"0,5 kg"`, `"2 un"`).

**Carrinho**
- `lib/cart.ts`: o item guarda `maxPerOrder`, `unit` (do `stock` público); `getCartSubtotal` usa `lineTotalCents`; `getCartItemCount` passa a contar **linhas** (somar kg com un não faz sentido no badge). `loadCartFromStorage` normaliza carrinhos antigos: sem `stock.maxPerOrder` → `maxPerOrder = 10` e unidade inteira; a quantidade passa por `clampQuantity`; itens com 0 são descartados.
- `cart-provider.tsx`: `addItem` soma `min(1, maxPerOrder)` (em unidade inteira, 1) e respeita `maxPerOrder`; `updateQuantity` usa `clampQuantity`; tudo em milli para evitar `0.1 + 0.2`.
- `cart-section.tsx`: os botões −/+ usam `stepFor`; a quantidade vira um `<input type="number" inputMode="decimal" step={step} min={step} max={maxPerOrder}>` com `label` acessível ("Quantidade de {nome} em {sigla}"), que confirma no `blur`/Enter com `clampQuantity`; mostra `formatQuantity` e "máx. {maxPerOrder} {sigla}" quando no limite; total da linha com `lineTotalCents`; envia `quantity` decimal.
- `add-to-cart-button.tsx`, `product-card.tsx`, `produto/[slug]/page.tsx`: esgotado = `!stock?.inStock` ou já no carrinho ≥ `maxPerOrder`. A página do produto mostra o preço "por {sigla}" quando a sigla ≠ `un` (ex.: "R$ 49,90 / kg").
- `pedido/[number]/page.tsx`: `"{n} unidade(s)"` → `formatQuantity(item.quantity, item.unitAbbreviation)`.

**Admin**
- `admin-unit-form.tsx` + `/admin/unidades`: checkbox "Permite quantidade fracionada (ex.: 0,5 kg)" e coluna/indicador "Fração: sim/não". `saveAdminUnitAction` envia `allowsFraction`. O erro de D5 da API aparece em `role="alert"`.
- `admin-stock-adjust-form.tsx`: recebe `allowsFraction`; `step` 0,001 ou 1, `inputMode` `decimal`/`numeric`; validação local (≤ 3 casas ou inteiro, `> 0`, `≤ MAX_ADJUST`; saída ≤ disponível em milli); mensagens com `formatQuantity`. Aceita vírgula (`"0,5"` → `0.5`).
- `admin-stock-unit-select.tsx`: mostra o erro de D5 vindo da API (sem lógica nova no cliente).
- `/admin/estoque`, `admin/produtos/page.tsx`, `admin-product-form.tsx`, `admin-dashboard.tsx`: exibir as quantidades com `formatQuantity` (`hasBalance` e ordenação continuam numéricos).

## 9. Critérios de aceite

1. Após a migração em um banco com dados: as somas de `Stock.availableQuantity`/`reservedQuantity` e de `OrderItem.quantity` são iguais às de antes; todas as unidades têm `allowsFraction = false`; o `OrderItem.unitAbbreviation` dos pedidos antigos é a sigla atual do estoque do produto; `totalCents` não muda.
2. `Quantity`: `0.1 + 0.2` em milli = `0.3`; `1.2345` → erro de 3 casas; `-1` → erro; `1.5` sem fração → erro de inteiro; `fromDecimalString("12.500").value === 12.5`; `toDecimalString()` de 0,5 = `"0.500"`.
3. `Money.multiplyByQuantity`: 4990 × 0,5 = 2495; 999 × 0,333 = 333 (332,667 → 333); 1001 × 0,5 = 501 (500,5 arredonda para cima); 1999 × 3 = 5997.
4. `POST orders` com 0,5 de um produto em kg (fração permitida) cria um item com `quantity: 0.5`, `unitAbbreviation: "kg"` e `totalCents` conforme D2; o estoque passa a ter `available − 0.5` e `reserved + 0.5`. Cancelar, excluir ou expirar o pedido libera exatamente 0,5.
5. `POST orders` com 1,5 de um produto em `un` → 400 "deve ser um numero inteiro"; com 1,2345 → 400 pelo DTO; com 11 (ou 6 + 5 do mesmo slug em linhas separadas) → 400 de quantidade máxima; com mais que o disponível → 400 "Estoque insuficiente para reserva."; a soma de 0,1 + 0,2 do mesmo slug reserva 0,3 exatos.
6. `GET products` e `GET products/:slug` não têm `availableQuantity`, `reservedQuantity` nem `stock.id`; `maxPerOrder = min(available, 10)` (2,5 com 2,5 kg; 10 com 50 un; 0 e `inStock: false` sem estoque). As rotas admin continuam com as quantidades exatas.
7. `PATCH admin/products/:id/stock` aceita `delta: 2.25` numa unidade fracionada; numa unidade inteira, `2.5` → 400; `1.0001` → 400 (DTO). A retirada concorrente continua atômica (o teste de integração existente passa).
8. `PATCH .../stock/unit` de `kg` para `un` com `available = 2.5` → 400 com a mensagem de D5; com 3 e 0 reservado → 200. `PATCH admin/measurement-units/:id` com `allowsFraction: false` enquanto um estoque dela tem 0,5 → 400; sem estoques fracionados → 200.
9. Integração (`repositories.integration.spec.ts`): `reserve` fracionado numa unidade sem fração é rejeitado pela guarda do banco; `changeUnit` com `requireIntegerQuantities` e saldo fracionado não altera a linha; Decimal ↔ `Quantity` é exato (`12.345` ida e volta).
10. Web: num produto em kg, o carrinho permite 0,5 com passos de 0,1, não passa de `maxPerOrder`, mostra "0,5 kg" e o total da linha arredondado igual ao do servidor; num produto em `un`, só inteiros. Um carrinho antigo no `localStorage` carrega sem erro. O badge do carrinho conta linhas.
11. Admin: o formulário de unidade alterna `allowsFraction`; o ajuste de estoque aceita "0,25" só em unidade fracionada; o pedido mostra "0,5 kg".
12. `use-cases/*` continuam sem `@nestjs/*`/`@prisma/client`; `Prisma.Decimal` não aparece fora de `infrastructure/` (verificar com grep).
13. `npm run lint`, `npm run typecheck`, `npm run test`, `npm run test:integration` (api) e `npm run build -w web` passam.

## 10. Riscos e dependências

- **Breaking change do contrato público** (`stock.*Quantity` → `inStock/maxPerOrder`) e dos pedidos (`quantity` decimal). O único consumidor é `apps/web`: API e web são publicadas juntas.
- **`Prisma.Decimal` vazando:** qualquer `record.availableQuantity` usado como `number` sem conversão quebra o typecheck. Isso é bom, mas exige revisar todos os mapeadores (`stock`, `product`, `order`). Não usar `Number(decimal)` em conta; só `fromDecimalString`.
- **Corrida no flag da unidade:** `countFractionalStocks` + `save` não é atômico com uma reserva fracionada simultânea (READ COMMITTED). A guarda de fração no `where` de `reserve` cobre a ordem inversa. A corrida é rara e aceita; o follow-up é fazer tudo em uma transação com `SELECT ... FOR UPDATE` na unidade.
- **`maxPerOrder` ainda revela o estoque exato quando ele é < 10** (inerente à decisão B). Aceito.
- **Gateway de pagamento:** o Mercado Pago exige `quantity` inteira nos itens. O adapter ainda não está implementado; quando for, enviar itens fracionados como `quantity: 1`, `unit_price = totalCents/100` e o título "0,5 kg {produto}". Por isso `PaymentGatewayItem` ganha `totalCents` e `unitAbbreviation`.
- **Teto do servidor (D4)** pode recusar pedidos legítimos acima de 10 (ex.: atacado). É uma constante única, fácil de mudar (Q1).
- **Migração:** `ALTER TYPE` regrava `Stock` e `OrderItem` (lock curto, tabelas pequenas). Sem rollback automático: restaurar o backup. Fazer o deploy em uma janela sem checkout ativo.

## 11. Tarefas (ordem de execução; cada uma fecha com testes)

**Backend**
1. VO `Quantity` + `Money.multiplyByQuantity`; remover `NonNegativeQuantity`. Specs em `value-objects.spec.ts` (critérios 2 e 3).
2. Domínio `inventory`: `MeasurementUnit.allowsFraction/allowFraction/disallowFraction`; `Stock` com `Quantity`, `quantityFor`, `reserve/release/adjustAvailable` (D3), `changeUnit` (D5), `inStock`, `maxPerOrder`; `stock-limits.ts`. Ajustar `stock.entity.spec.ts` e `measurement-unit.entity.spec.ts`.
3. Domínio `orders`: `OrderItem` (`Quantity`, `unitAbbreviation`, `totalCents` D2); `order.entity.spec.ts` com subtotal fracionado.
4. ~~Schema + migração (§4) + seeds; validar em Postgres descartável (critério 1).~~ **Feito pelo Architect** (resultado em §4; registrar em `docs/runs/` no fechamento).
5. Infra: `PrismaStockRepository` (conversões, guardas de fração, `changeUnit` raw), `PrismaMeasurementUnitRepository` (`allowsFraction`, `countFractionalStocks`), `PrismaProductRepository`, `PrismaOrderRepository`. Casos de integração (critério 9).
6. Use cases de `inventory` (create/update/list unit, change-stock-unit) + `unit.output.ts`; specs com repositório em memória (critério 8).
7. `create-order` (soma em milli, D3, D4, snapshot) e os fluxos de `release`; `AdjustProductStock`; `PaymentGatewayItem`. Atualizar `order.use-cases.spec.ts` e `payment.use-cases.spec.ts` (critérios 4, 5 e 7).
8. Presentation: `public-product.output.ts` + `CatalogController`; DTOs (`AdjustStockDto`, `CreateOrderItemDto`, unidade); serializer de pedido; `admin-product.output.ts`. Teste do mapper público (critério 6).

**Frontend**
9. Tipos (`ApiPublicProduct`/`ApiAdminProduct`, `allowsFraction`, `unitAbbreviation`), `toFeaturedProduct`, `lib/quantity.ts`.
10. Carrinho: `lib/cart.ts` (normalização, subtotal, contagem), `cart-provider`, `cart-section` (input decimal acessível), `add-to-cart-button`, `product-card`, página de produto (preço por sigla).
11. Admin: unidades (`allowsFraction`), `admin-stock-adjust-form`, exibição com `formatQuantity` em estoque/produtos/dashboard/formulário; página de pedido.
12. QA final: lint, typecheck, test, test:integration e build; verificação manual do critério 10/11 (teclado e leitor de tela no input de quantidade) registrada em `docs/runs/`.

## 12. Perguntas (resolvidas com os padrões em 2026-11-16)

Q1 = sim (servidor impõe 10 por produto); Q2 = passo fixo 0,1; Q3 = qualquer valor > 0 com até 3 casas; Q4 = sim (`kg` + produto demo).


- **Q1:** o servidor deve impor `MAX_QUANTITY_PER_ORDER` (padrão: **sim**, D4) ou só o carrinho?
- **Q2:** o passo do cliente para unidades fracionadas é fixo em 0,1 (padrão), com digitação livre até 3 casas. Um passo configurável por unidade (`MeasurementUnit.step`) fica para depois?
- **Q3:** quantidade mínima por item fracionado: o padrão é qualquer valor > 0 com até 3 casas (ex.: 0,001 kg). Precisa de um mínimo comercial (ex.: 0,1)?
- **Q4:** o seed deve criar `kg` e um produto demo fracionado (padrão: sim)?
