import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { decimalToQuantity } from "../../../../infrastructure/prisma/decimal-quantity";
import { PrismaService } from "../../../../infrastructure/prisma/prisma.service";
import { Address } from "../../domain/entities/address.entity";
import { Customer } from "../../domain/entities/customer.entity";
import { Order, OrderStatus } from "../../domain/entities/order.entity";
import { OrderItem } from "../../domain/entities/order-item.entity";
import { Payment, PaymentMethod, PaymentStatus } from "../../domain/entities/payment.entity";
import { OrderRepository, OrderSummarySnapshot } from "../../domain/repositories/order.repository";

type PrismaOrderRecord = {
  id: string;
  number: string;
  customerId: string | null;
  userId: string | null;
  shippingAddressId: string;
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
  status: OrderStatus;
  createdAt: Date;
  customer: {
    id: string;
    name: string;
    email: string | null;
    phone: string;
    document: string | null;
  } | null;
  shippingAddress: {
    id: string;
    customerId: string | null;
    cep: string;
    street: string;
    number: string;
    complement: string | null;
    district: string;
    city: string;
    state: string;
    reference: string | null;
  };
  items: Array<{
    id: string;
    productId: string;
    productName: string;
    quantity: Prisma.Decimal;
    unitAbbreviation: string;
    unitPriceCents: number;
    variantId: string | null;
  }>;
  payment: {
    id: string;
    orderId: string;
    method: PaymentMethod;
    status: PaymentStatus;
    amountCents: number;
    externalReference: string | null;
    gatewayReference: string | null;
    provider: string | null;
    checkoutUrl: string | null;
    qrCodeText: string | null;
    qrCodeBase64: string | null;
    instructions: string[];
    expiresAt: Date | null;
  } | null;
};

function mapOrder(record: PrismaOrderRecord) {
  return Order.create({
    id: record.id,
    number: record.number,
    customerId: record.customerId,
    userId: record.userId,
    customer: record.customer
      ? Customer.create({
          id: record.customer.id,
          name: record.customer.name,
          email: record.customer.email,
          phone: record.customer.phone,
          document: record.customer.document
        })
      : null,
    shippingAddress: Address.create({
      id: record.shippingAddress.id,
      customerId: record.shippingAddress.customerId,
      cep: record.shippingAddress.cep,
      street: record.shippingAddress.street,
      number: record.shippingAddress.number,
      complement: record.shippingAddress.complement,
      district: record.shippingAddress.district,
      city: record.shippingAddress.city,
      state: record.shippingAddress.state,
      reference: record.shippingAddress.reference
    }),
    items: record.items.map((item) =>
      OrderItem.create({
        id: item.id,
        productId: item.productId,
        productName: item.productName,
        quantity: decimalToQuantity(item.quantity, "Quantidade do item do pedido"),
        unitAbbreviation: item.unitAbbreviation,
        unitPriceCents: item.unitPriceCents,
        variantId: item.variantId
      })
    ),
    subtotalCents: record.subtotalCents,
    shippingCents: record.shippingCents,
    status: record.status,
    createdAt: record.createdAt,
    payment: record.payment
      ? Payment.create({
          id: record.payment.id,
          orderId: record.payment.orderId,
          method: record.payment.method,
          status: record.payment.status,
          amountCents: record.payment.amountCents,
          externalReference: record.payment.externalReference,
          gatewayReference: record.payment.gatewayReference,
          provider: record.payment.provider,
          checkoutUrl: record.payment.checkoutUrl,
          qrCodeText: record.payment.qrCodeText,
          qrCodeBase64: record.payment.qrCodeBase64,
          instructions: record.payment.instructions,
          expiresAt: record.payment.expiresAt
        })
      : null
  });
}

@Injectable()
export class PrismaOrderRepository implements OrderRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        customer: true,
        shippingAddress: true,
        items: true,
        payment: true
      }
    });

    return order ? mapOrder(order as PrismaOrderRecord) : null;
  }

  async findByNumber(number: string) {
    const order = await this.prisma.order.findUnique({
      where: { number },
      include: {
        customer: true,
        shippingAddress: true,
        items: true,
        payment: true
      }
    });

    return order ? mapOrder(order as PrismaOrderRecord) : null;
  }

  async findByPaymentGatewayReference(gatewayReference: string) {
    const order = await this.prisma.order.findFirst({
      where: {
        payment: {
          gatewayReference
        }
      },
      include: {
        customer: true,
        shippingAddress: true,
        items: true,
        payment: true
      }
    });

    return order ? mapOrder(order as PrismaOrderRecord) : null;
  }

  async findExpiredAwaitingPayment(now: Date, createdBefore: Date, limit = 50) {
    const orders = (await this.prisma.order.findMany({
      where: {
        status: { in: [OrderStatus.CREATED, OrderStatus.AWAITING_PAYMENT] },
        OR: [
          { payment: { is: { status: PaymentStatus.PENDING, expiresAt: { lte: now } } } },
          { payment: { is: { status: PaymentStatus.PENDING, expiresAt: null } }, createdAt: { lte: createdBefore } },
          { payment: { is: null }, createdAt: { lte: createdBefore } }
        ]
      },
      include: {
        customer: true,
        shippingAddress: true,
        items: true,
        payment: true
      },
      orderBy: [{ createdAt: "asc" }],
      take: limit
    })) as PrismaOrderRecord[];

    return orders.map(mapOrder);
  }

  async findAll(limit = 50) {
    const orders = (await this.prisma.order.findMany({
      include: {
        customer: true,
        shippingAddress: true,
        items: true,
        payment: true
      },
      orderBy: [{ createdAt: "desc" }],
      take: limit
    })) as PrismaOrderRecord[];

    return orders.map((order) => mapOrder(order as PrismaOrderRecord));
  }

  async findByUserId(userId: string, limit = 50) {
    const orders = (await this.prisma.order.findMany({
      where: { userId },
      include: { customer: true, shippingAddress: true, items: true, payment: true },
      orderBy: [{ createdAt: "desc" }], take: limit
    })) as PrismaOrderRecord[];
    return orders.map(mapOrder);
  }

  async findIdsByUserEmailCreatedBefore(email: string, createdBefore: Date, limit = 200) {
    const orders = await this.prisma.order.findMany({
      where: { user: { email }, createdAt: { lt: createdBefore } },
      select: { id: true },
      orderBy: [{ createdAt: "asc" }],
      take: limit
    });
    return orders.map((order: { id: string }) => order.id);
  }

  async save(order: Order, tx?: Prisma.TransactionClient) {
    const client = tx ?? this.prisma;

    await client.order.upsert({
      where: { id: order.id },
      create: {
        id: order.id,
        number: order.number,
        user: order.userId ? { connect: { id: order.userId } } : undefined,
        customer: order.customer
          ? {
              connectOrCreate: {
                where: { id: order.customer.id },
                create: {
                  id: order.customer.id,
                  name: order.customer.name,
                  email: order.customer.email,
                  phone: order.customer.phone,
                  document: order.customer.document
                }
              }
            }
          : undefined,
        shippingAddress: {
          create: {
            id: order.shippingAddress.id,
            customerId: order.shippingAddress.customerId,
            cep: order.shippingAddress.cep,
            street: order.shippingAddress.street,
            number: order.shippingAddress.number,
            complement: order.shippingAddress.complement,
            district: order.shippingAddress.district,
            city: order.shippingAddress.city,
            state: order.shippingAddress.state,
            reference: order.shippingAddress.reference
          }
        },
        items: {
          create: order.items.map((item) => ({
            id: item.id,
            productId: item.productId,
            productName: item.productName,
            quantity: item.quantityValue.toDecimalString(),
            unitAbbreviation: item.unitAbbreviation,
            unitPriceCents: item.unitPriceCents,
            variantId: item.variantId,
            totalCents: item.totalCents
          }))
        },
        payment: order.payment
          ? {
              create: {
                id: order.payment.id,
                method: order.payment.method,
                status: order.payment.status,
                amountCents: order.payment.amountCents,
                externalReference: order.payment.externalReference,
                gatewayReference: order.payment.gatewayReference,
                provider: order.payment.provider,
                checkoutUrl: order.payment.checkoutUrl,
                qrCodeText: order.payment.qrCodeText,
                qrCodeBase64: order.payment.qrCodeBase64,
                instructions: order.payment.instructions,
                expiresAt: order.payment.expiresAt
              }
            }
          : undefined,
        subtotalCents: order.subtotalCents,
        shippingCents: order.shippingCents,
        totalCents: order.totalCents,
        status: order.status
      },
      update: {
        subtotalCents: order.subtotalCents,
        shippingCents: order.shippingCents,
        totalCents: order.totalCents,
        status: order.status,
        payment: order.payment
          ? {
              upsert: {
                create: {
                  id: order.payment.id,
                  method: order.payment.method,
                  status: order.payment.status,
                  amountCents: order.payment.amountCents,
                  externalReference: order.payment.externalReference,
                  gatewayReference: order.payment.gatewayReference,
                  provider: order.payment.provider,
                  checkoutUrl: order.payment.checkoutUrl,
                  qrCodeText: order.payment.qrCodeText,
                  qrCodeBase64: order.payment.qrCodeBase64,
                  instructions: order.payment.instructions,
                  expiresAt: order.payment.expiresAt
                },
                update: {
                  method: order.payment.method,
                  status: order.payment.status,
                  amountCents: order.payment.amountCents,
                  externalReference: order.payment.externalReference,
                  gatewayReference: order.payment.gatewayReference,
                  provider: order.payment.provider,
                  checkoutUrl: order.payment.checkoutUrl,
                  qrCodeText: order.payment.qrCodeText,
                  qrCodeBase64: order.payment.qrCodeBase64,
                  instructions: order.payment.instructions,
                  expiresAt: order.payment.expiresAt
                }
              }
            }
          : undefined
      }
    });
  }

  async delete(id: string, tx?: Prisma.TransactionClient) {
    await (tx ?? this.prisma).order.delete({ where: { id } });
  }

  async summarize(since: Date): Promise<OrderSummarySnapshot> {
    const [groups, createdSince] = await Promise.all([
      this.prisma.order.groupBy({
        by: ["status"],
        _count: { _all: true },
        _sum: { totalCents: true }
      }),
      this.prisma.order.count({ where: { createdAt: { gte: since } } })
    ]);

    return {
      byStatus: groups.map((group) => ({
        status: group.status as OrderStatus,
        count: group._count._all,
        totalCents: group._sum.totalCents ?? 0
      })),
      createdSince
    };
  }
}
