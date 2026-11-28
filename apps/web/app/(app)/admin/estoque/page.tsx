import Link from "next/link";
import { cookies } from "next/headers";
import { PageHeader } from "../../../../components/page-header";
import { StatCard, StatError } from "../../../../components/stat-card";
import { formatQuantity } from "../../../../lib/quantity";
import { requireAdmin } from "../../../../lib/session";
import { AdminStockUnitSelect } from "../../../../components/admin-stock-unit-select";
import { getAdminProducts, getAdminUnits } from "../../../../lib/storefront-api";

export const dynamic = "force-dynamic";

const LOW_STOCK_THRESHOLD = 5;
const LIST_LIMIT = 6;

type StockLevel = "out" | "low" | "ok" | "none";

function stockLevel(available: number | null): StockLevel {
  if (available === null) return "none";
  if (available <= 0) return "out";
  if (available <= LOW_STOCK_THRESHOLD) return "low";
  return "ok";
}

const levelLabel: Record<StockLevel, string> = {
  out: "Esgotado",
  low: "Baixo",
  ok: "Normal",
  none: "Sem cadastro"
};

const levelClass: Record<StockLevel, string> = {
  out: "border-[color:var(--danger-border)] bg-[color:var(--danger-soft)] text-[color:var(--danger)]",
  low: "border-[color:var(--danger-border)] text-[color:var(--danger)]",
  ok: "border-[color:var(--success-border)] text-[color:var(--success)]",
  none: "border-[color:var(--border)] text-muted"
};

/** Cor da barra de saude; a legenda textual carrega a mesma informacao (a barra e decorativa). */
const levelBar: Record<StockLevel, string> = {
  ok: "bg-[color:var(--success)]",
  low: "bg-[color:var(--accent)]",
  out: "bg-[color:var(--danger)]",
  none: "bg-[color:var(--border)]"
};

const levelOrder: StockLevel[] = ["ok", "low", "out", "none"];

const primaryButton =
  "inline-flex items-center rounded-full bg-[#1d1712] px-5 py-3 text-sm font-semibold text-[#fffaf2] transition hover:bg-[#34261d] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--background)]";

function Qty({ value, unit }: { value: number | null; unit?: { name: string; abbreviation: string } }) {
  if (value === null) return <>—</>;
  return (
    <>
      {formatQuantity(value)}
      {unit ? (
        <>
          {" "}
          <abbr title={unit.name} className="text-xs font-normal text-muted no-underline">
            {unit.abbreviation}
          </abbr>
        </>
      ) : null}
    </>
  );
}

function entryHref(productId: string) {
  return `/admin/estoque/entrada?produto=${encodeURIComponent(productId)}`;
}

export default async function AdminEstoquePage() {
  await requireAdmin();
  const cookieHeader = (await cookies()).toString();
  const [products, units] = await Promise.all([getAdminProducts(cookieHeader), getAdminUnits(cookieHeader)]);

  const header = (
    <PageHeader
      title="Estoque"
      actions={
        <Link href="/admin/estoque/entrada" className={primaryButton}>
          Registrar entrada
        </Link>
      }
    />
  );

  if (!products || !units) {
    return (
      <>
        {header}
        <StatError label="o estoque" />
      </>
    );
  }

  // Esgotados e com estoque baixo primeiro, para priorizar reposicao.
  const rows = products
    .map((product) => {
      const available = product.stock?.availableQuantity ?? null;
      return { product, available, reserved: product.stock?.reservedQuantity ?? 0, level: stockLevel(available) };
    })
    .sort((a, b) => (a.available ?? Number.MAX_SAFE_INTEGER) - (b.available ?? Number.MAX_SAFE_INTEGER) || a.product.name.localeCompare(b.product.name, "pt-BR"));

  // Nao somamos quantidades: unidades diferentes (kg, un...) nao sao comparaveis. Os indicadores contam produtos.
  const counts: Record<StockLevel, number> = { ok: 0, low: 0, out: 0, none: 0 };
  for (const row of rows) counts[row.level] += 1;
  const total = rows.length;
  const reservedRows = rows.filter((row) => row.reserved > 0).sort((a, b) => b.reserved - a.reserved);
  const restockRows = rows.filter((row) => row.level === "out" || row.level === "low");
  const healthyPercent = total === 0 ? 0 : Math.round((counts.ok / total) * 100);

  return (
    <>
      {header}
      {total === 0 ? (
        <div className="surface rounded-[24px] p-6 text-sm text-muted">
          Nenhum produto cadastrado.{" "}
          <Link href="/admin/produtos/novo" className="font-semibold underline">
            Criar produto
          </Link>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Em estoque normal" value={counts.ok} hint={`${healthyPercent}% dos ${total} produtos`} />
            <StatCard label="Estoque baixo" value={counts.low} hint={`Até ${LOW_STOCK_THRESHOLD} disponíveis`} href={counts.low > 0 ? "#reposicao" : undefined} />
            <StatCard label="Esgotados" value={counts.out} href={counts.out > 0 ? "#reposicao" : undefined} />
            <StatCard label="Com reserva" value={reservedRows.length} hint="Em pedidos aguardando pagamento" />
          </div>

          <section className="surface rounded-[24px] p-5" aria-labelledby="stock-health-title">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="stock-health-title" className="text-lg font-semibold">Saúde do estoque</h2>
              <p className="text-sm text-muted">{total} produtos</p>
            </div>
            <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-[color:var(--accent-soft)]" aria-hidden="true">
              {levelOrder.map((level) =>
                counts[level] > 0 ? <div key={level} className={levelBar[level]} style={{ width: `${(counts[level] / total) * 100}%` }} /> : null
              )}
            </div>
            <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
              {levelOrder.map((level) => (
                <li key={level} className="flex items-center gap-2">
                  <span className={`h-2.5 w-2.5 rounded-full ${levelBar[level]}`} aria-hidden="true" />
                  <span className="text-muted">{levelLabel[level]}</span>
                  <strong className="tabular-nums">{counts[level]}</strong>
                </li>
              ))}
            </ul>
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <section id="reposicao" className="surface scroll-mt-24 rounded-[24px] p-5" aria-labelledby="restock-title">
              <h2 id="restock-title" className="text-lg font-semibold">Precisa de reposição</h2>
              {restockRows.length === 0 ? (
                <p className="mt-3 text-sm text-muted">Estoque em dia.</p>
              ) : (
                <ul className="mt-3 divide-y divide-[color:var(--border)]">
                  {restockRows.slice(0, LIST_LIMIT).map(({ product, available, level }) => (
                    <li key={product.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{product.name}</span>
                        <span className="tabular-nums text-[color:var(--danger)]">
                          {levelLabel[level]} · <Qty value={available} unit={product.stock?.unit} />
                        </span>
                      </span>
                      <Link href={entryHref(product.id)} className="shrink-0 rounded-full border border-[color:var(--border)] px-3 py-1.5 text-xs font-semibold hover:bg-[color:var(--accent-soft)]">
                        Dar entrada<span className="sr-only"> em {product.name}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {restockRows.length > LIST_LIMIT ? (
                <p className="mt-2 text-xs text-muted">+{restockRows.length - LIST_LIMIT} na tabela abaixo.</p>
              ) : null}
            </section>

            <section className="surface rounded-[24px] p-5" aria-labelledby="reserved-title">
              <h2 id="reserved-title" className="text-lg font-semibold">Reservas em aberto</h2>
              {reservedRows.length === 0 ? (
                <p className="mt-3 text-sm text-muted">Nenhuma reserva no momento.</p>
              ) : (
                <ul className="mt-3 divide-y divide-[color:var(--border)]">
                  {reservedRows.slice(0, LIST_LIMIT).map(({ product, reserved, available }) => (
                    <li key={product.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{product.name}</span>
                        <span className="text-muted">
                          Disponível: <Qty value={available} unit={product.stock?.unit} />
                        </span>
                      </span>
                      <strong className="shrink-0 tabular-nums">
                        <Qty value={reserved} unit={product.stock?.unit} />
                      </strong>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="surface rounded-[24px] p-5" aria-labelledby="all-stock-title">
            <h2 id="all-stock-title" className="text-lg font-semibold">Todos os produtos</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-muted">
                  <tr className="border-b border-[color:var(--border)]">
                    <th scope="col" className="py-2 pr-4 font-medium">Produto</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Situação</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Unidade</th>
                    <th scope="col" className="py-2 pr-4 text-right font-medium">Disponível</th>
                    <th scope="col" className="py-2 pr-4 text-right font-medium">Reservado</th>
                    <th scope="col" className="py-2 font-medium"><span className="sr-only">Ações</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--border)]">
                  {rows.map(({ product, available, reserved, level }) => (
                    <tr key={product.id}>
                      <th scope="row" className="py-3 pr-4 font-semibold">
                        <Link href={`/admin/produtos/${product.id}`} className="hover:underline">
                          {product.name}
                        </Link>
                        {product.active ? null : <span className="ml-2 text-xs font-normal text-muted">Inativo</span>}
                      </th>
                      <td className="py-3 pr-4">
                        <span className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${levelClass[level]}`}>{levelLabel[level]}</span>
                      </td>
                      <td className="py-3 pr-4">
                        {product.stock ? (
                          <AdminStockUnitSelect
                            productId={product.id}
                            productName={product.name}
                            currentUnitId={product.stock.unit.id}
                            units={units}
                            hasBalance={product.stock.availableQuantity + product.stock.reservedQuantity > 0}
                          />
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-right font-semibold tabular-nums">
                        <Qty value={available} unit={product.stock?.unit} />
                      </td>
                      <td className="py-3 pr-4 text-right tabular-nums">
                        {product.stock ? <Qty value={reserved} unit={product.stock.unit} /> : "—"}
                      </td>
                      <td className="py-3 text-right">
                        {product.stock ? (
                          <Link href={entryHref(product.id)} className="whitespace-nowrap text-sm font-semibold underline">
                            Entrada<span className="sr-only"> em {product.name}</span>
                          </Link>
                        ) : (
                          <Link href={`/admin/produtos/${product.id}`} className="whitespace-nowrap text-sm font-semibold underline">
                            Cadastrar estoque<span className="sr-only"> de {product.name}</span>
                          </Link>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
