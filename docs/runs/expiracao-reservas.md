# Run: expiração de reservas e baixa de estoque por pedido

Fluxo: enxuto com regra de domínio (executado inline, sem subagentes).

## Entregue
- Entrada de estoque sem "Saída": saída acontece só pelos pedidos.
- Agendamento (`ExpireStockReservationsService`, a cada 60s): pedidos não pagos vencidos são cancelados e o reservado volta ao disponível. Agora cobre pagamento sem `expiresAt` (ou sem pagamento) pelo TTL `ORDER_RESERVATION_TTL_MINUTES` (padrão 30). Um pedido com falha não trava os demais.
- Criação do pedido: sem prazo do gateway, `payment.expiresAt = agora + TTL`.
- `Order.changeStatus` devolve o efeito no estoque (`release`/`consume`/`none`) e bloqueia reabrir cancelado e voltar pago para pendente.
- Pago (webhook ou admin) baixa a reserva (`Stock.consume` + `StockRepository.consume`, atômico). Cancelamento pelo admin de pedido pendente libera. Exclusão só libera se o pedido ainda segura reserva.
- Webhook PAID em pedido já cancelado: pedido segue cancelado, pagamento fica PAID (estorno manual).
- Migration `20261128120000_reconcile_reserved_stock`: reduz o reservado ao total dos pedidos pendentes (remove o reservado acumulado de pedidos pagos). Disponível não muda.
- Página do pedido mostra o prazo de pagamento.

## Verificação
- API: `npm run test` 92/92 PASS · `npm run test:integration` 15/15 PASS (testcontainers, inclui a migration) · typecheck/lint PASS.
- Web: typecheck/lint/`next build` PASS.

## Follow-ups
- Corrida agendamento × webhook simultâneo no mesmo pedido (sem lock otimista no save do pedido).
- `ExpireStockReservationsService` e use cases de pedido importam Prisma/Nest na camada de aplicação (pré-existente).
- Estorno automático para pagamento recebido após expiração.
