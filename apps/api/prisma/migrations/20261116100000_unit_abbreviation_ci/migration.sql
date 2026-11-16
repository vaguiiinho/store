-- Unicidade de sigla de unidade ignorando maiusculas/minusculas (follow-up 5 de
-- docs/runs/estoque-unidades-categorias.md). A aplicacao ja compara sem caso; este indice
-- fecha a corrida entre duas requisicoes simultaneas ("KG" e "kg").
--
-- Indice funcional nao e representavel no schema.prisma: `prisma migrate dev` vai acusar drift
-- e propor removê-lo; mantenha-o. Em producao usamos `migrate deploy`, que nao faz diff.
--
-- Se ja houver siglas duplicadas sem caso, o indice nao e criado (a migracao nao falha o deploy);
-- um NOTICE e emitido e o admin precisa renomear uma delas e reaplicar o indice manualmente.
DO $$
BEGIN
  IF EXISTS (
    SELECT lower("abbreviation") FROM "MeasurementUnit" GROUP BY 1 HAVING count(*) > 1
  ) THEN
    RAISE NOTICE 'Siglas duplicadas (sem caso) em MeasurementUnit; indice MeasurementUnit_abbreviation_lower_key nao criado.';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS "MeasurementUnit_abbreviation_lower_key"
      ON "MeasurementUnit" (lower("abbreviation"));
  END IF;
END $$;
