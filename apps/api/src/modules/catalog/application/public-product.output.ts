import { Product } from "../domain/entities/product.entity";

export type PublicProductOutput = {
  id: string;
  name: string;
  slug: string;
  description: string;
  priceCents: number;
  images: string[];
  active: boolean;
  category: { id: string; name: string; slug: string };
  variants: Array<{ id: string; name: string; value: string; sku: string | null; active: boolean }>;
  stock: { inStock: boolean; maxPerOrder: number; unit: { abbreviation: string; allowsFraction: boolean } } | null;
};

/** Contrato publico: sem quantidades exatas nem ids de estoque/unidade. */
export function toPublicProductOutput(product: Product): PublicProductOutput {
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    description: product.description,
    priceCents: product.priceCents,
    images: [...product.images],
    active: product.active,
    category: { id: product.category.id, name: product.category.name, slug: product.category.slug },
    variants: product.variants.map((variant) => ({
      id: variant.id,
      name: variant.name,
      value: variant.value,
      sku: variant.sku,
      active: variant.active
    })),
    stock: product.stock
      ? {
          inStock: product.stock.inStock,
          maxPerOrder: product.stock.maxPerOrder(),
          unit: { abbreviation: product.stock.unit.abbreviation, allowsFraction: product.stock.unit.allowsFraction }
        }
      : null
  };
}
