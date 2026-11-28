import { clampQuantity, DEFAULT_MAX_PER_ORDER, lineTotalCents } from "./quantity";
import type { ApiPublicStock, FeaturedProduct } from "./storefront-content";

export type CartItem = FeaturedProduct & {
  quantity: number;
};

export type CartState = {
  items: CartItem[];
};

export const CART_STORAGE_KEY = "loja-ritual-cart";

/** Limites do item (unidade e teto por pedido), com padrao seguro para carrinhos antigos. */
export function getCartLimits(item: { stock?: ApiPublicStock }) {
  const stock = item.stock as Partial<NonNullable<ApiPublicStock>> | null | undefined;
  const maxPerOrder = typeof stock?.maxPerOrder === "number" ? stock.maxPerOrder : DEFAULT_MAX_PER_ORDER;
  return {
    maxPerOrder,
    allowsFraction: stock?.unit?.allowsFraction === true,
    abbreviation: stock?.unit?.abbreviation ?? "un"
  };
}

function normalizeStock(stock: unknown): NonNullable<ApiPublicStock> {
  const legacy = (stock ?? {}) as { maxPerOrder?: unknown; inStock?: unknown; unit?: { abbreviation?: unknown; allowsFraction?: unknown } };
  const hasShape = typeof legacy.maxPerOrder === "number";
  return {
    inStock: hasShape ? legacy.inStock !== false : true,
    maxPerOrder: hasShape ? (legacy.maxPerOrder as number) : DEFAULT_MAX_PER_ORDER,
    unit: {
      abbreviation: typeof legacy.unit?.abbreviation === "string" ? legacy.unit.abbreviation : "un",
      allowsFraction: hasShape && legacy.unit?.allowsFraction === true
    }
  };
}

export function createCartItem(product: FeaturedProduct, quantity = 1): CartItem {
  return {
    ...product,
    quantity
  };
}

export function loadCartFromStorage() {
  if (typeof window === "undefined") {
    return { items: [] } satisfies CartState;
  }

  const rawValue = window.localStorage.getItem(CART_STORAGE_KEY);

  if (!rawValue) {
    return { items: [] } satisfies CartState;
  }

  try {
    const parsed = JSON.parse(rawValue) as CartState;

    if (!parsed || !Array.isArray(parsed.items)) {
      return { items: [] } satisfies CartState;
    }

    const items: CartItem[] = [];
    for (const raw of parsed.items) {
      if (
        !raw ||
        typeof raw.slug !== "string" ||
        typeof raw.name !== "string" ||
        typeof raw.priceCents !== "number" ||
        typeof raw.quantity !== "number"
      ) {
        continue;
      }
      const stock = normalizeStock(raw.stock);
      const quantity = clampQuantity(raw.quantity, stock.maxPerOrder, stock.unit.allowsFraction);
      if (quantity > 0) items.push({ ...raw, stock, quantity });
    }
    return { items } satisfies CartState;
  } catch {
    return { items: [] } satisfies CartState;
  }
}

export function persistCartToStorage(state: CartState) {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(state));
}

export function getCartItemCount(state: CartState) {
  // Conta linhas: somar kg com un nao faz sentido no badge.
  return state.items.length;
}

export function getCartSubtotal(state: CartState) {
  return state.items.reduce((sum, item) => sum + lineTotalCents(item.priceCents, item.quantity), 0);
}
