import Link from "next/link";
import { cookies } from "next/headers";
import { PageHeader } from "../../../../../components/page-header";
import { StatError } from "../../../../../components/stat-card";
import { AdminStockEntryForm, type StockEntryProduct } from "../../../../../components/admin-stock-entry-form";
import { requireAdmin } from "../../../../../lib/session";
import { getAdminProducts } from "../../../../../lib/storefront-api";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ produto?: string | string[] }> };

export default async function AdminEstoqueEntradaPage({ searchParams }: Props) {
  await requireAdmin();
  const cookieHeader = (await cookies()).toString();
  const [products, params] = await Promise.all([getAdminProducts(cookieHeader), searchParams]);

  const header = (
    <PageHeader
      title="Entrada de estoque"
      actions={
        <Link href="/admin/estoque" className="text-sm font-semibold underline">
          Ver visão geral
        </Link>
      }
    />
  );

  if (!products) {
    return (
      <>
        {header}
        <StatError label="os produtos" />
      </>
    );
  }

  // So produtos com estoque cadastrado recebem movimento; o cadastro do estoque e feito no produto.
  const entryProducts: StockEntryProduct[] = products
    .flatMap((product) =>
      product.stock
        ? [{ id: product.id, name: product.name, category: product.category.name, active: product.active, available: product.stock.availableQuantity, unit: product.stock.unit }]
        : []
    )
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const withoutStock = products.length - entryProducts.length;

  // Pre-selecao via ?produto=<id>, aceita apenas ids presentes na lista.
  const requested = typeof params.produto === "string" ? params.produto : undefined;
  const initialProductId = entryProducts.some((product) => product.id === requested) ? requested : undefined;

  return (
    <>
      {header}
      {entryProducts.length === 0 ? (
        <div className="surface rounded-[24px] p-6 text-sm text-muted">
          Nenhum produto com estoque cadastrado.{" "}
          <Link href="/admin/produtos" className="font-semibold underline">
            Ir para produtos
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          <AdminStockEntryForm key={initialProductId ?? "none"} products={entryProducts} initialProductId={initialProductId} />
          {withoutStock > 0 ? (
            <p className="text-sm text-muted">
              {withoutStock === 1 ? "1 produto não aparece" : `${withoutStock} produtos não aparecem`} por não ter estoque cadastrado.{" "}
              <Link href="/admin/produtos" className="font-semibold underline">
                Cadastrar no produto
              </Link>
            </p>
          ) : null}
        </div>
      )}
    </>
  );
}
