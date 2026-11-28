-- Quantidades fracionadas (ate 3 casas) e snapshot da sigla da unidade no item do pedido.
-- Spec: docs/specs/quantidades-fracionadas.md (§4). ADR: docs/adr/0002-quantidades-decimais.md
--
-- Preserva os dados: os valores inteiros atuais viram o mesmo numero em DECIMAL(12,3)
-- (24 -> 24.000); nenhum totalCents e recalculado. Escrita a mao (nao use `prisma migrate dev`:
-- o drift pre-existente de DEFAULT gen_random_uuid() e do indice lower(abbreviation) faria o
-- Prisma propor removê-los).
--
-- Roda como um unico lote (transacao implicita). Todos os passos toleram reexecucao manual:
-- ADD COLUMN IF NOT EXISTS, troca de tipo so quando a coluna ainda e integer e backfill so
-- de linhas com a sigla NULL.
--
-- ALTER COLUMN TYPE reescreve "Stock" e "OrderItem" com lock exclusivo (tabelas pequenas):
-- aplique numa janela sem checkout ativo. Sem rollback automatico: restaure o backup.

-- 1. MeasurementUnit.allowsFraction: todas as unidades existentes nascem sem fracao (D7).
ALTER TABLE "MeasurementUnit" ADD COLUMN IF NOT EXISTS "allowsFraction" BOOLEAN NOT NULL DEFAULT false;

-- 2. Stock: quantidades em DECIMAL(12,3). Os defaults 0 sao recriados no tipo novo.
DO $$
BEGIN
  IF (SELECT data_type FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'Stock' AND column_name = 'availableQuantity') = 'integer' THEN
    ALTER TABLE "Stock"
      ALTER COLUMN "availableQuantity" DROP DEFAULT,
      ALTER COLUMN "availableQuantity" TYPE DECIMAL(12,3) USING "availableQuantity"::DECIMAL(12,3),
      ALTER COLUMN "availableQuantity" SET DEFAULT 0;
  END IF;

  IF (SELECT data_type FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'Stock' AND column_name = 'reservedQuantity') = 'integer' THEN
    ALTER TABLE "Stock"
      ALTER COLUMN "reservedQuantity" DROP DEFAULT,
      ALTER COLUMN "reservedQuantity" TYPE DECIMAL(12,3) USING "reservedQuantity"::DECIMAL(12,3),
      ALTER COLUMN "reservedQuantity" SET DEFAULT 0;
  END IF;

  -- 3. OrderItem.quantity em DECIMAL(12,3) (sem default).
  IF (SELECT data_type FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'OrderItem' AND column_name = 'quantity') = 'integer' THEN
    ALTER TABLE "OrderItem"
      ALTER COLUMN "quantity" TYPE DECIMAL(12,3) USING "quantity"::DECIMAL(12,3);
  END IF;
END $$;

-- 4. OrderItem.unitAbbreviation (snapshot, D6). Nasce nula, recebe a sigla atual da unidade do
--    Stock do produto ("Stock"."productId" e UNIQUE) e so entao vira NOT NULL. Sem default:
--    a aplicacao e obrigada a gravar o snapshot. Item sem Stock (nao deveria existir) -> 'un'.
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "unitAbbreviation" TEXT;

UPDATE "OrderItem" oi
SET "unitAbbreviation" = COALESCE(
  (SELECT mu."abbreviation"
   FROM "Stock" s
   JOIN "MeasurementUnit" mu ON mu."id" = s."unitId"
   WHERE s."productId" = oi."productId"),
  'un'
)
WHERE oi."unitAbbreviation" IS NULL;

ALTER TABLE "OrderItem" ALTER COLUMN "unitAbbreviation" SET NOT NULL;
