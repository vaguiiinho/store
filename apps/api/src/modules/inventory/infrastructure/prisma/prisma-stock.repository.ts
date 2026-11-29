import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../../infrastructure/prisma/prisma.service";
import { decimalToQuantity } from "../../../../infrastructure/prisma/decimal-quantity";
import { DomainError } from "../../../shared/domain/errors/domain-error";
import { Quantity } from "../../../shared/domain/value-objects/quantity.value-object";
import { MeasurementUnit } from "../../domain/entities/measurement-unit.entity";
import { Stock } from "../../domain/entities/stock.entity";
import { StockRepository } from "../../domain/repositories/stock.repository";

type PrismaStockRecord = {
  id: string;
  productId: string;
  variantId: string | null;
  availableQuantity: Prisma.Decimal;
  reservedQuantity: Prisma.Decimal;
  unit: { id: string; name: string; abbreviation: string; active: boolean; allowsFraction: boolean };
};

const withUnit = { unit: true } as const;

@Injectable()
export class PrismaStockRepository implements StockRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByProductId(productId: string) {
    const stock = await this.prisma.stock.findFirst({
      where: {
        productId,
        variantId: null
      },
      include: withUnit
    });

    return stock ? this.toEntity(stock) : null;
  }

  async findByProductAndVariant(productId: string, variantId?: string | null) {
    if (!variantId) {
      return this.findByProductId(productId);
    }

    const stock = await this.prisma.stock.findFirst({
      where: {
        productId,
        variantId
      },
      include: withUnit
    });

    return stock ? this.toEntity(stock) : null;
  }

  async reserve(productId: string, variantId: string | null, quantity: Quantity, tx?: Prisma.TransactionClient) {
    const client = tx ?? this.prisma;
    const stock = await this.findByProductAndVariant(productId, variantId);

    if (!stock) {
      throw new DomainError("Estoque nao encontrado.");
    }

    const amount = quantity.toDecimalString();
    const result = await client.stock.updateMany({
      where: {
        id: stock.id,
        availableQuantity: {
          gte: amount
        },
        ...this.fractionGuard(quantity)
      },
      data: {
        availableQuantity: {
          decrement: amount
        },
        reservedQuantity: {
          increment: amount
        }
      }
    });

    if (result.count === 0) {
      if (await this.rejectsFraction(client, stock.id, quantity)) {
        throw new DomainError("Quantidade de reserva deve ser um numero inteiro para esta unidade.");
      }
      throw new DomainError("Estoque insuficiente para reserva.");
    }

    const updatedStock = await client.stock.findUnique({
      where: { id: stock.id },
      include: withUnit
    });

    if (!updatedStock) {
      throw new DomainError("Estoque nao encontrado.");
    }

    return this.toEntity(updatedStock);
  }

  async consume(productId: string, variantId: string | null, quantity: Quantity, tx?: Prisma.TransactionClient) {
    const client = tx ?? this.prisma;
    const stock = await this.findByProductAndVariant(productId, variantId);

    if (!stock) {
      throw new DomainError("Estoque nao encontrado.");
    }

    const amount = quantity.toDecimalString();
    // Guarda atomica: so baixa se ainda houver reserva suficiente.
    const result = await client.stock.updateMany({
      where: { id: stock.id, reservedQuantity: { gte: amount } },
      data: { reservedQuantity: { decrement: amount } }
    });

    if (result.count === 0) {
      throw new DomainError("Nao ha estoque reservado suficiente.");
    }

    const updatedStock = await client.stock.findUnique({ where: { id: stock.id }, include: withUnit });

    if (!updatedStock) {
      throw new DomainError("Estoque nao encontrado.");
    }

    return this.toEntity(updatedStock);
  }

  async release(productId: string, variantId: string | null, quantity: Quantity, tx?: Prisma.TransactionClient) {
    const client = tx ?? this.prisma;
    const stock = await this.findByProductAndVariant(productId, variantId);

    if (!stock) {
      throw new DomainError("Estoque nao encontrado.");
    }

    const amount = quantity.toDecimalString();
    const result = await client.stock.updateMany({
      where: {
        id: stock.id,
        reservedQuantity: {
          gte: amount
        }
      },
      data: {
        availableQuantity: {
          increment: amount
        },
        reservedQuantity: {
          decrement: amount
        }
      }
    });

    if (result.count === 0) {
      throw new DomainError("Nao ha estoque reservado suficiente.");
    }

    const updatedStock = await client.stock.findUnique({
      where: { id: stock.id },
      include: withUnit
    });

    if (!updatedStock) {
      throw new DomainError("Estoque nao encontrado.");
    }

    return this.toEntity(updatedStock);
  }

  async save(stock: Stock, tx?: Prisma.TransactionClient) {
    const client = tx ?? this.prisma;

    await client.stock.upsert({
      where: { id: stock.id },
      create: {
        id: stock.id,
        productId: stock.productId,
        variantId: stock.variantId,
        unitId: stock.unit.id,
        availableQuantity: stock.availableQuantity.toDecimalString(),
        reservedQuantity: stock.reservedQuantity.toDecimalString()
      },
      update: {
        availableQuantity: stock.availableQuantity.toDecimalString(),
        reservedQuantity: stock.reservedQuantity.toDecimalString()
      }
    });
  }

  async changeUnit(stockId: string, unitId: string, requireIntegerQuantities: boolean) {
    let updated: number;

    try {
      updated = await this.prisma.$executeRaw(Prisma.sql`
        UPDATE "Stock" SET "unitId" = ${unitId}, "updatedAt" = now()
        WHERE "id" = ${stockId}
          AND (NOT ${requireIntegerQuantities}
            OR ("availableQuantity" = trunc("availableQuantity") AND "reservedQuantity" = trunc("reservedQuantity")))
      `);
    } catch (error) {
      if (this.isForeignKeyViolation(error)) throw new DomainError("Unidade nao encontrada.");
      throw error;
    }

    if (updated > 0) return;

    const exists = await this.prisma.stock.findUnique({ where: { id: stockId }, select: { id: true } });
    if (!exists) throw new DomainError("Estoque nao encontrado.");
    throw new DomainError(
      "Estoque possui quantidade fracionada. Ajuste para um valor inteiro antes de trocar para esta unidade."
    );
  }

  async adjustAvailable(productId: string, variantId: string | null, delta: number) {
    const stock = await this.findByProductAndVariant(productId, variantId);
    if (!stock) throw new DomainError("Estoque nao encontrado.");
    // Valida a regra no dominio e aplica o ajuste de forma atomica: um save() a partir desta
    // leitura sobrescreveria reservas feitas em paralelo pelo checkout.
    stock.adjustAvailable(delta);
    const amount = stock.quantityFor(Math.abs(delta), "Ajuste de estoque");
    const value = amount.toDecimalString();
    const result = await this.prisma.stock.updateMany({
      where: {
        id: stock.id,
        ...(delta < 0 ? { availableQuantity: { gte: value } } : {}),
        ...this.fractionGuard(amount)
      },
      data: { availableQuantity: delta < 0 ? { decrement: value } : { increment: value } }
    });
    if (result.count === 0) {
      if (await this.rejectsFraction(this.prisma, stock.id, amount)) {
        throw new DomainError("Ajuste de estoque deve ser um numero inteiro para esta unidade.");
      }
      throw new DomainError("Estoque insuficiente para esta retirada.");
    }
    const updated = await this.prisma.stock.findUnique({ where: { id: stock.id }, include: withUnit });
    if (!updated) throw new DomainError("Estoque nao encontrado.");
    return this.toEntity(updated);
  }

  /** Quantidade fracionada so passa se a unidade do estoque permitir (filtro de relacao, atomico no UPDATE). */
  private fractionGuard(quantity: Quantity) {
    return quantity.isInteger ? {} : { unit: { is: { allowsFraction: true } } };
  }

  private async rejectsFraction(client: Prisma.TransactionClient | PrismaService, stockId: string, quantity: Quantity) {
    if (quantity.isInteger) return false;
    const current = await client.stock.findUnique({ where: { id: stockId }, include: withUnit });
    return !!current && !current.unit.allowsFraction;
  }

  private isForeignKeyViolation(error: unknown) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
    const meta = error.meta as { code?: string } | undefined;
    return error.code === "P2003" || meta?.code === "23503";
  }

  private toEntity(stock: PrismaStockRecord) {
    return Stock.create({
      id: stock.id,
      productId: stock.productId,
      variantId: stock.variantId,
      availableQuantity: decimalToQuantity(stock.availableQuantity, "Estoque disponivel"),
      reservedQuantity: decimalToQuantity(stock.reservedQuantity, "Estoque reservado"),
      unit: MeasurementUnit.create(stock.unit)
    });
  }
}
