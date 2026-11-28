import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { decimalToQuantity } from "../../../../infrastructure/prisma/decimal-quantity";
import { withPrismaErrors } from "../../../../infrastructure/prisma/prisma-errors";
import { PrismaService } from "../../../../infrastructure/prisma/prisma.service";
import { Category } from "../../domain/entities/category.entity";
import { Product } from "../../domain/entities/product.entity";
import { Variant } from "../../domain/entities/variant.entity";
import { MeasurementUnit } from "../../../inventory/domain/entities/measurement-unit.entity";
import { Stock } from "../../../inventory/domain/entities/stock.entity";
import { ProductRepository } from "../../domain/repositories/product.repository";

type PrismaProductRecord = {
  id: string;
  name: string;
  slug: string;
  description: string;
  priceCents: number;
  active: boolean;
  images: string[];
  category: {
    id: string;
    name: string;
    slug: string;
    active: boolean;
  };
  variants: Array<{
    id: string;
    productId: string;
    name: string;
    value: string;
    sku: string | null;
    active: boolean;
  }>;
  stock: {
    id: string;
    productId: string;
    variantId: string | null;
    availableQuantity: Prisma.Decimal;
    reservedQuantity: Prisma.Decimal;
    unit: { id: string; name: string; abbreviation: string; active: boolean; allowsFraction: boolean };
  } | null;
};

const productInclude = {
  category: true,
  variants: true,
  stock: { include: { unit: true } }
} as const;

const PRODUCT_WRITE_ERRORS = {
  P2002: "Slug ja esta em uso por outro produto.",
  P2003: "Categoria ou unidade nao encontrada.",
  P2025: "Produto, categoria ou unidade nao encontrado."
};

@Injectable()
export class PrismaProductRepository implements ProductRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: string) {
    const product = await this.prisma.product.findUnique({ where: { id }, include: productInclude });

    return product ? this.toEntity(product) : null;
  }

  async findBySlug(slug: string) {
    const product = await this.prisma.product.findUnique({ where: { slug }, include: productInclude });

    return product ? this.toEntity(product) : null;
  }

  async findAll(activeOnly = true) {
    const products: PrismaProductRecord[] = await this.prisma.product.findMany({
      where: activeOnly ? { active: true } : undefined,
      include: productInclude,
      orderBy: [{ createdAt: "desc" }]
    });

    return products.map((product) => this.toEntity(product));
  }

  async save(product: Product) {
    await withPrismaErrors(() => this.prisma.product.upsert({
      where: { id: product.id },
      create: {
        id: product.id,
        name: product.name,
        slug: product.slug,
        description: product.description,
        priceCents: product.priceCents,
        active: product.active,
        images: product.images,
        category: { connect: { id: product.category.id } },
        stock: product.stock
          ? {
              create: {
                id: product.stock.id,
                availableQuantity: product.stock.availableQuantity.toDecimalString(),
                reservedQuantity: product.stock.reservedQuantity.toDecimalString(),
                unit: { connect: { id: product.stock.unit.id } }
              }
            }
          : undefined
      },
      update: {
        name: product.name,
        slug: product.slug,
        description: product.description,
        priceCents: product.priceCents,
        active: product.active,
        images: product.images
      }
    }), PRODUCT_WRITE_ERRORS);
  }

  async update(product: Product) {
    await withPrismaErrors(() => this.prisma.product.update({
      where: { id: product.id },
      data: {
        name: product.name,
        slug: product.slug,
        description: product.description,
        priceCents: product.priceCents,
        active: product.active,
        images: product.images,
        categoryId: product.category.id
      }
    }), PRODUCT_WRITE_ERRORS);
  }

  async delete(id: string) {
    await this.prisma.product.delete({ where: { id } });
  }

  private toEntity(product: PrismaProductRecord) {
    return Product.create({
      id: product.id,
      name: product.name,
      slug: product.slug,
      description: product.description,
      priceCents: product.priceCents,
      images: product.images,
      active: product.active,
      category: Category.create({
        id: product.category.id,
        name: product.category.name,
        slug: product.category.slug,
        active: product.category.active
      }),
      variants: product.variants.map((variant) =>
        Variant.create({
          id: variant.id,
          productId: variant.productId,
          name: variant.name,
          value: variant.value,
          sku: variant.sku,
          active: variant.active
        })
      ),
      stock: product.stock
        ? Stock.create({
            id: product.stock.id,
            productId: product.id,
            variantId: product.stock.variantId,
            availableQuantity: decimalToQuantity(product.stock.availableQuantity, "Estoque disponivel"),
            reservedQuantity: decimalToQuantity(product.stock.reservedQuantity, "Estoque reservado"),
            unit: MeasurementUnit.create(product.stock.unit)
          })
        : null
    });
  }
}
