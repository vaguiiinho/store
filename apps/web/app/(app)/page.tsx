import Link from "next/link";
import { ProductCard } from "../../components/product-card";
import { BoltIcon, SearchIcon, ShieldIcon, TruckIcon } from "../../components/icons";
import { getFeaturedProducts } from "../../lib/storefront-api";
import type { FeaturedProduct } from "../../lib/storefront-content";

type SortKey = "relevancia" | "menor-preco" | "maior-preco" | "nome";

type HomePageProps = {
  searchParams: Promise<{ q?: string; categoria?: string; ordem?: string }>;
};

const sortOptions: Array<{ key: SortKey; label: string }> = [
  { key: "relevancia", label: "Relevância" },
  { key: "menor-preco", label: "Menor preço" },
  { key: "maior-preco", label: "Maior preço" },
  { key: "nome", label: "Nome" }
];

const benefits = [
  { icon: <TruckIcon className="h-5 w-5" />, title: "Entrega para todo o estado", text: "Capital, interior e litoral" },
  { icon: <BoltIcon className="h-5 w-5" />, title: "Pagamento por Pix", text: "Confirmação rápida" },
  { icon: <ShieldIcon className="h-5 w-5" />, title: "Compra segura", text: "Seus dados protegidos" }
];

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--background)]";

function parseSort(raw?: string): SortKey {
  return sortOptions.some((option) => option.key === raw) ? (raw as SortKey) : "relevancia";
}

function sortProducts(products: FeaturedProduct[], sort: SortKey) {
  // Esgotados vao para o fim em qualquer ordenacao.
  const available = (product: FeaturedProduct) => (product.stock?.inStock === false ? 1 : 0);
  const byKey: Record<SortKey, (a: FeaturedProduct, b: FeaturedProduct) => number> = {
    relevancia: () => 0,
    "menor-preco": (a, b) => a.priceCents - b.priceCents,
    "maior-preco": (a, b) => b.priceCents - a.priceCents,
    nome: (a, b) => a.name.localeCompare(b.name, "pt-BR")
  };
  return [...products].sort((a, b) => available(a) - available(b) || byKey[sort](a, b));
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const params = await searchParams;
  const products = await getFeaturedProducts();
  const rawQuery = params.q?.trim() ?? "";
  const query = rawQuery.toLowerCase();
  const selectedCategory = params.categoria?.trim() ?? "";
  const sort = parseSort(params.ordem);

  const categories = Array.from(
    new Map(products.flatMap((product) => (product.category ? [[product.category.slug, product.category] as const] : []))).values()
  ).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const categoryName = categories.find((category) => category.slug === selectedCategory)?.name;

  const filtered = sortProducts(
    products.filter((product) => {
      const matchesQuery =
        query.length === 0 ||
        [product.name, product.description, product.badge, ...product.details, ...(product.category ? [product.category.name] : [])]
          .join(" ")
          .toLowerCase()
          .includes(query);
      const matchesCategory = selectedCategory.length === 0 || product.category?.slug === selectedCategory;
      return matchesQuery && matchesCategory;
    }),
    sort
  );

  function hrefWith(changes: { categoria?: string; ordem?: SortKey }) {
    const search = new URLSearchParams();
    if (rawQuery) search.set("q", rawQuery);
    const categoria = changes.categoria ?? selectedCategory;
    if (categoria) search.set("categoria", categoria);
    const ordem = changes.ordem ?? sort;
    if (ordem !== "relevancia") search.set("ordem", ordem);
    const qs = search.toString();
    return qs ? `/?${qs}` : "/";
  }

  const title = rawQuery ? `Resultados para “${rawQuery}”` : (categoryName ?? "Todos os produtos");

  return (
    <div className="space-y-4">
      <form method="get" role="search" className="flex overflow-hidden rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-strong)] focus-within:border-[color:var(--accent)]">
        <label className="flex-1">
          <span className="sr-only">Buscar produto</span>
          <input
            type="search"
            name="q"
            defaultValue={rawQuery}
            placeholder="Busque aqui seu produto"
            className="h-12 w-full bg-transparent px-4 text-sm outline-none placeholder:text-[color:var(--muted)]"
          />
        </label>
        {selectedCategory ? <input type="hidden" name="categoria" value={selectedCategory} /> : null}
        {sort !== "relevancia" ? <input type="hidden" name="ordem" value={sort} /> : null}
        <button type="submit" aria-label="Buscar" className={`flex w-14 items-center justify-center bg-[color:var(--accent)] text-[color:var(--background)] transition hover:opacity-90 ${focusRing}`}>
          <SearchIcon />
        </button>
      </form>

      <nav aria-label="Departamentos" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <ul className="flex min-w-max gap-1 rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-strong)] p-1">
          {[{ slug: "", name: "Todos" }, ...categories].map((category) => {
            const active = category.slug === selectedCategory;
            return (
              <li key={category.slug || "todos"}>
                <Link
                  href={hrefWith({ categoria: category.slug })}
                  aria-current={active ? "page" : undefined}
                  className={`block whitespace-nowrap rounded-md px-3 py-2 text-xs font-bold uppercase tracking-wide transition ${focusRing} ${
                    active ? "bg-[color:var(--accent)] text-[color:var(--background)]" : "text-muted hover:bg-[color:var(--accent-soft)] hover:text-[color:var(--foreground)]"
                  }`}
                >
                  {category.name}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <ul className="grid gap-2 sm:grid-cols-3" aria-label="Benefícios">
        {benefits.map((benefit) => (
          <li key={benefit.title} className="flex items-center gap-3 rounded-lg border border-[color:var(--border)] bg-[color:var(--surface)] px-3 py-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[color:var(--accent-soft)] text-[color:var(--accent-strong)]">{benefit.icon}</span>
            <span className="min-w-0">
              <span className="block truncate text-xs font-bold uppercase tracking-wide">{benefit.title}</span>
              <span className="block truncate text-xs text-muted">{benefit.text}</span>
            </span>
          </li>
        ))}
      </ul>

      <section aria-labelledby="listing-title" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-[color:var(--border)] pb-2">
          <div>
            <h1 id="listing-title" className="text-lg font-extrabold uppercase tracking-tight sm:text-xl">{title}</h1>
            <p className="text-xs text-muted">{filtered.length === 1 ? "1 produto" : `${filtered.length} produtos`}</p>
          </div>
          <nav aria-label="Ordenar por" className="flex flex-wrap items-center gap-1 text-xs">
            <span className="mr-1 text-muted">Ordenar:</span>
            {sortOptions.map((option) => {
              const active = option.key === sort;
              return (
                <Link
                  key={option.key}
                  href={hrefWith({ ordem: option.key })}
                  aria-current={active ? "true" : undefined}
                  className={`rounded-md px-2 py-1 font-semibold transition ${focusRing} ${
                    active ? "bg-[color:var(--accent-soft)] text-[color:var(--accent-strong)]" : "text-muted hover:text-[color:var(--foreground)]"
                  }`}
                >
                  {option.label}
                </Link>
              );
            })}
          </nav>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-strong)] p-8 text-center">
            <p className="font-semibold">Nenhum produto encontrado</p>
            <Link href="/" className="mt-3 inline-block text-sm font-semibold underline">
              Limpar filtros
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4 2xl:grid-cols-5">
            {filtered.map((product) => (
              <ProductCard key={product.slug} product={product} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
