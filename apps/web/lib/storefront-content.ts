/** Estoque publico: sem quantidades exatas. */
export type ApiPublicStock = {
  inStock: boolean;
  maxPerOrder: number;
  unit: { abbreviation: string; allowsFraction: boolean };
} | null;

export type FeaturedProduct = {
  slug: string;
  name: string;
  description: string;
  priceCents: number;
  badge: string;
  note: string;
  details: string[];
  category: {
    slug: string;
    name: string;
  } | null;
  images?: string[];
  variants?: Array<{
    name: string;
    value: string;
    sku?: string | null;
  }>;
  stock?: ApiPublicStock;
};
