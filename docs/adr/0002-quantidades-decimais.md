# ADR 0002 — Quantidades decimais (3 casas) e unidade que permite fração

Status: aceito (2026-11-16). Spec: `docs/specs/quantidades-fracionadas.md`. Migração: `20261116120000_fractional_quantities`.

## Contexto
Produtos vendidos por peso/volume (kg, L) precisam de quantidades como 0,5. Estoque, reservas e itens de pedido eram `INT`. O preço continua por unidade de medida (`priceCents` por kg).

## Decisão
1. **Banco:** `Stock.availableQuantity`/`reservedQuantity` e `OrderItem.quantity` são `DECIMAL(12,3)` (exato). Valores existentes não mudam (`24` → `24.000`); `increment`/`decrement`/`gte` atômicos continuam no banco. Inteiros escalados (milésimos em `INT`/`BIGINT`) foram rejeitados: trocariam o significado da coluna para SQL, relatórios e seeds, e `INT` limitaria a 2.147.483 unidades.
2. **Domínio:** VO `Quantity` (shared) guarda milésimos inteiros (`milli`); soma, subtração, comparação e preço × quantidade nunca usam ponto flutuante. Total do item = `floor((priceCents × milli + 500) / 1000)` (meio para cima, por item); subtotal = soma dos itens arredondados.
3. **Fronteiras:** `Prisma.Decimal` fica só em `infrastructure/` (lido com `toFixed(3)` → `Quantity.fromDecimalString`, gravado como string). JSON usa `number` decimal (máx. 3 casas).
4. **Regra por unidade:** `MeasurementUnit.allowsFraction` (padrão `false`, inclusive para unidades existentes). Sem fração, a quantidade tem de ser inteira; a regra vive no domínio e é reforçada no banco (filtro de relação no `updateMany` da reserva/ajuste e `UPDATE` condicional na troca de unidade).
5. `OrderItem.unitAbbreviation` guarda o snapshot da sigla (sem default no banco).

## Consequências
- Quebra de contrato: quantidades de pedido/estoque podem ser decimais (API e web publicadas juntas).
- Gateways que exigem quantidade inteira (Mercado Pago) recebem item fracionado como `quantity: 1` com o total do item.
- `CartItem` (módulo `cart` da API, sem uso) continua `INT`.
- A migração reescreve `Stock` e `OrderItem` (lock curto); sem rollback automático.
