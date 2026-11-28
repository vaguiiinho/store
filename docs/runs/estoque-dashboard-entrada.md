# Run: estoque — dashboard e menu de entrada

Fluxo: **enxuto** (só frontend, reaproveita `PATCH /admin/products/:id/stock` existente). Executado inline, sem subagentes.

## Entregue
- `/admin/produtos`: removidos os botões `− estoque` / `+ estoque`; "Excluir" virou `AdminProductDeleteControl`.
- `/admin/estoque`: visão geral em formato de dashboard — KPIs (normal/baixo/esgotado/com reserva), barra de saúde com legenda textual, "Precisa de reposição" (atalho "Dar entrada"), "Reservas em aberto" e tabela com troca de unidade.
- `/admin/estoque/entrada` (novo item "Entrada" no grupo Estoque da sidebar): formulário de entrada com saída para correção, pré-seleção via `?produto=<id>` e lista de lançamentos da sessão.
- Sidebar: `NavItem.exact` para "Visão geral" não acender em `/admin/estoque/entrada`.
- Server actions de ajuste/exclusão de produto passaram a validar UUID.
- Removidos `admin-product-inventory-control.tsx` e `admin-stock-adjust-form.tsx` (sem uso).

## Verificação
- `npm run typecheck` (web): PASS · `npm run lint` (web): PASS · `next build`: PASS.
- Web não tem testes automatizados; API não foi alterada.
- Sem verificação visual (Chromium/Playwright indisponível no ambiente).

## Follow-ups
- Histórico persistente de movimentações (exige backend: tabela de movimentos + use case).
- Teste e2e/a11y das telas de estoque quando houver Playwright.
