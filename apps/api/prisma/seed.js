/* eslint-disable @typescript-eslint/no-require-imports */
const { PrismaClient } = require("@prisma/client");
const { seedUnits, seedCategories, seedProducts } = require("./seed-data");

const prisma = new PrismaClient();

/**
 * Garante a unidade do seed e devolve o id real. Reaproveita uma unidade com a mesma sigla (sem caso)
 * criada pelo admin com outro id (ex.: "kg"), em vez de violar a unicidade da sigla. Nao sobrescreve
 * nome, sigla nem "active"; so liga "allowsFraction" quando o seed precisa (ligar nunca invalida dados).
 */
async function ensureUnit(unit) {
  const existing =
    (await prisma.measurementUnit.findUnique({ where: { id: unit.id } })) ??
    (await prisma.measurementUnit.findFirst({
      where: { abbreviation: { equals: unit.abbreviation, mode: "insensitive" } }
    }));

  if (!existing) {
    await prisma.measurementUnit.create({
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
    await prisma.measurementUnit.update({ where: { id: existing.id }, data: { allowsFraction: true } });
  }

  return existing.id;
}

async function seedCatalog() {
  const unitIds = new Map();
  for (const unit of seedUnits) {
    unitIds.set(unit.id, await ensureUnit(unit));
  }

  for (const category of seedCategories) {
    await prisma.category.upsert({
      where: { id: category.id },
      create: {
        id: category.id,
        name: category.name,
        slug: category.slug,
        active: true
      },
      update: {
        name: category.name,
        slug: category.slug,
        active: true
      }
    });
  }

  for (const product of seedProducts) {
    await prisma.product.upsert({
      where: { id: product.id },
      create: {
        id: product.id,
        name: product.name,
        slug: product.slug,
        description: product.description,
        priceCents: product.priceCents,
        active: true,
        images: [...product.images],
        category: { connect: { slug: product.categorySlug } }
      },
      update: {
        name: product.name,
        slug: product.slug,
        description: product.description,
        priceCents: product.priceCents,
        active: true,
        images: [...product.images],
        category: { connect: { slug: product.categorySlug } }
      }
    });

    // productId e UNIQUE: a migracao pode ter criado o Stock com outro id.
    await prisma.stock.upsert({
      where: { productId: product.id },
      create: {
        id: product.stock.id,
        productId: product.id,
        unitId: unitIds.get(product.stock.unitId),
        availableQuantity: product.stock.availableQuantity,
        reservedQuantity: product.stock.reservedQuantity
      },
      update: {
        unitId: unitIds.get(product.stock.unitId),
        availableQuantity: product.stock.availableQuantity,
        reservedQuantity: product.stock.reservedQuantity
      }
    });
  }
}

async function main() {
  await seedCatalog();
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
