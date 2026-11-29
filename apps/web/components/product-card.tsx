import Link from "next/link";
import { AddToCartButton } from "./add-to-cart-button";
import { formatCurrencyBRL } from "../lib/format";
import type { FeaturedProduct } from "../lib/storefront-content";

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--background)]";

/** Card compacto de vitrine: imagem quadrada, nome em ate 3 linhas, preco em destaque e botao de largura total. */
export function ProductCard({ product }: { product: FeaturedProduct }) {
  const soldOut = !product.stock?.inStock;
  const unit = product.stock?.unit.abbreviation;
  const href = `/produto/${product.slug}`;

  return (
    <article className="group flex flex-col rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-strong)] p-3 transition hover:-translate-y-0.5 hover:shadow-[0_8px_24px_rgba(29,23,18,0.12)] motion-reduce:transition-none motion-reduce:hover:translate-y-0">
      <Link href={href} aria-label={product.name} tabIndex={-1} className="relative block aspect-square overflow-hidden rounded-md bg-[color:var(--accent-soft)]">
        {product.images?.[0] ? (
          <img src={product.images[0]} alt="" className={`h-full w-full object-cover transition group-hover:scale-[1.03] motion-reduce:transition-none ${soldOut ? "opacity-50" : ""}`} loading="lazy" />
        ) : (
          <div className="grid-dots h-full w-full" />
        )}
        <span className="absolute left-1.5 top-1.5 max-w-[80%] truncate rounded bg-[color:var(--surface-strong)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[color:var(--accent-strong)] shadow-sm">
          {product.badge}
        </span>
      </Link>

      <Link href={href} className={`mt-2 line-clamp-2 min-h-[2.5rem] text-[13px] font-medium leading-5 hover:underline ${focusRing}`}>
        {product.name}
      </Link>

      <div className="mt-auto pt-2">
        {soldOut ? (
          <p className="text-sm font-bold uppercase text-[color:var(--danger)]">Esgotado</p>
        ) : (
          <>
            <p className="text-xl font-extrabold leading-tight tracking-tight text-[color:var(--accent-strong)] tabular-nums">
              {formatCurrencyBRL(product.priceCents)}
              {unit && unit !== "un" ? <span className="text-xs font-semibold text-muted"> /{unit}</span> : null}
            </p>
            <p className="text-[11px] text-muted">no Pix ou cartão</p>
          </>
        )}
        <div className="mt-2">
          <AddToCartButton product={product} variant="block" />
        </div>
      </div>
    </article>
  );
}
