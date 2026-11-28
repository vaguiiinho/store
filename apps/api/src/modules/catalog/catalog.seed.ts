import { Injectable, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../../infrastructure/prisma/prisma.service";
import { seedCategories, seedProducts, seedUnits } from "./catalog.seed-data";

@Injectable()
export class CatalogSeedService implements OnModuleInit {
  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    const productCount = await this.prisma.product.count();

    if (productCount > 0) {
      return;
    }

    const unitIds = new Map<string, string>();
    for (const unit of seedUnits) {
      unitIds.set(unit.id, await this.ensureUnit(unit));
    }

    for (const category of seedCategories) {
      await this.prisma.category.create({
        data: {
          id: category.id,
          name: category.name,
          slug: category.slug,
          active: true
        }
      });
    }

    for (const product of seedProducts) {
      await this.prisma.product.create({
        data: {
          id: product.id,
          name: product.name,
          slug: product.slug,
          description: product.description,
          priceCents: product.priceCents,
          active: true,
          images: [...product.images],
          category: { connect: { slug: product.categorySlug } },
          stock: {
            create: {
              id: product.stock.id,
              unit: { connect: { id: unitIds.get(product.stock.unitId) ?? product.stock.unitId } },
              availableQuantity: product.stock.availableQuantity,
              reservedQuantity: product.stock.reservedQuantity
            }
          }
        }
      });
    }
  }
  /** Reaproveita uma unidade de mesma sigla (sem caso) criada pelo admin; ver prisma/seed.js. */
  private async ensureUnit(unit: (typeof seedUnits)[number]) {
    const existing =
      (await this.prisma.measurementUnit.findUnique({ where: { id: unit.id } })) ??
      (await this.prisma.measurementUnit.findFirst({
        where: { abbreviation: { equals: unit.abbreviation, mode: "insensitive" } }
      }));

    if (!existing) {
      await this.prisma.measurementUnit.create({
        data: {
          id: unit.id,
          name: unit.name,
          abbreviation: unit.abbreviation,
          active: true,
          allowsFraction: unit.allowsFraction
        }
      });
      return unit.id;
    }

    if (unit.allowsFraction && !existing.allowsFraction) {
      await this.prisma.measurementUnit.update({ where: { id: existing.id }, data: { allowsFraction: true } });
    }

    return existing.id;
  }
}
