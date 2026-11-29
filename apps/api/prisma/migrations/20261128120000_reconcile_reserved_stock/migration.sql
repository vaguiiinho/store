-- Reconcilia Stock.reservedQuantity com os pedidos que ainda seguram reserva.
--
-- Ate aqui, pedido pago nao baixava a reserva: o reservado de pedidos pagos/enviados/entregues
-- ficava para sempre. A partir desta versao o pagamento consome a reserva; este passo remove o
-- excesso acumulado. O disponivel NAO muda (aquele estoque ja foi vendido).
--
-- reservado correto = soma dos itens de pedidos CREATED/AWAITING_PAYMENT do produto
-- (Stock.productId e unico: um estoque por produto). LEAST garante que so reduzimos, nunca
-- aumentamos o reservado sem tirar do disponivel. Idempotente.
WITH open_reserved AS (
  SELECT st.id AS stock_id,
         COALESCE((
           SELECT SUM(oi."quantity")
           FROM "OrderItem" oi
           JOIN "Order" o ON o.id = oi."orderId"
           WHERE oi."productId" = st."productId"
             AND o."status" IN ('CREATED', 'AWAITING_PAYMENT')
         ), 0) AS qty
  FROM "Stock" st
)
UPDATE "Stock" AS s
SET "reservedQuantity" = LEAST(s."reservedQuantity", r.qty),
    "updatedAt" = NOW()
FROM open_reserved r
WHERE r.stock_id = s.id
  AND s."reservedQuantity" > r.qty;
