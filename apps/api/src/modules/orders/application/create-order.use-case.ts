import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { Inject, Injectable } from "@nestjs/common";
import { DomainError } from "../../shared/domain/errors/domain-error";
import { PrismaService } from "../../../infrastructure/prisma/prisma.service";
import { PRODUCT_REPOSITORY } from "../../catalog/catalog.tokens";
import { ProductRepository } from "../../catalog/domain/repositories/product.repository";
import { STOCK_REPOSITORY } from "../../inventory/inventory.tokens";
import { StockRepository } from "../../inventory/domain/repositories/stock.repository";
import { PAYMENT_GATEWAY } from "../../payments/payments.tokens";
import { PaymentGateway } from "../../payments/domain/payment-gateway";
import { CUSTOMER_REPOSITORY, ORDER_REPOSITORY, RESERVATION_TTL_MINUTES } from "../orders.tokens";
import { DEFAULT_RESERVATION_TTL_MINUTES, reservationExpiresAt } from "../domain/reservation-policy";
import { CustomerRepository } from "../domain/repositories/customer.repository";
import { OrderRepository } from "../domain/repositories/order.repository";
import { Address } from "../domain/entities/address.entity";
import { Customer } from "../domain/entities/customer.entity";
import { Order, OrderStatus } from "../domain/entities/order.entity";
import { OrderItem } from "../domain/entities/order-item.entity";
import { Quantity } from "../../shared/domain/value-objects/quantity.value-object";
import { MAX_QUANTITY_PER_ORDER } from "../../inventory/domain/stock-limits";
import { Payment, PaymentMethod } from "../domain/entities/payment.entity";

export type ShippingRegion = "capital" | "interior" | "litoral";

export type CreateOrderItemInput = {
  productSlug: string;
  quantity: number;
  variantId?: string | null;
};

export type CreateOrderInput = {
  userId?: string | null;
  customer: {
    name: string;
    email?: string | null;
    phone: string;
    document?: string | null;
  };
  shippingAddress: {
    cep: string;
    street: string;
    number: string;
    complement?: string | null;
    district: string;
    city: string;
    state: string;
    reference?: string | null;
  };
  shippingRegion: ShippingRegion;
  paymentMethod: PaymentMethod;
  items: CreateOrderItemInput[];
};
export type CreateOrderOutput = Order;

type ResolvedOrderItemInput = Omit<CreateOrderItemInput, "quantity"> & { quantity: Quantity };

const shippingTable: Record<ShippingRegion, number> = {
  capital: 1500,
  interior: 2300,
  litoral: 2900
};

function generateOrderNumber() {
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
  const suffix = randomUUID().slice(0, 6).toUpperCase();

  return `ORD-${stamp}-${suffix}`;
}

@Injectable()
export class CreateOrderUseCase {
  constructor(
    @Inject(PRODUCT_REPOSITORY)
    private readonly productRepository: ProductRepository,
    @Inject(STOCK_REPOSITORY)
    private readonly stockRepository: StockRepository,
    @Inject(PAYMENT_GATEWAY)
    private readonly paymentGateway: PaymentGateway,
    @Inject(CUSTOMER_REPOSITORY)
    private readonly customerRepository: CustomerRepository,
    @Inject(ORDER_REPOSITORY)
    private readonly orderRepository: OrderRepository,
    private readonly prisma: PrismaService,
    @Inject(RESERVATION_TTL_MINUTES)
    private readonly reservationTtl: number = DEFAULT_RESERVATION_TTL_MINUTES
  ) {}

  async execute(input: CreateOrderInput): Promise<CreateOrderOutput> {
    if (input.items.length === 0) {
      throw new DomainError("Adicione ao menos um item ao pedido.");
    }

    // Soma em milesimos (sem ponto flutuante); a regra de inteiro/limite depende da unidade do estoque.
    const items = Array.from(
      input.items.reduce((grouped, item) => {
        const quantity = this.parseQuantity(item.quantity);
        const key = `${item.productSlug}:${item.variantId ?? ""}`;
        const current = grouped.get(key);
        grouped.set(key, current ? { ...current, quantity: current.quantity.add(quantity) } : { ...item, quantity });
        return grouped;
      }, new Map<string, ResolvedOrderItemInput>()).values()
    );

    const customerRecord = input.customer.email
      ? await this.customerRepository.findByEmail(input.customer.email)
      : null;

    const customer =
      customerRecord ??
      Customer.create({
        id: randomUUID(),
        name: input.customer.name,
        phone: input.customer.phone,
        email: input.customer.email ?? null,
        document: input.customer.document ?? null
      });

    customer.updateProfile(input.customer);

    const order = Order.create({
      id: randomUUID(),
      number: generateOrderNumber(),
      customerId: customer.id,
      userId: input.userId ?? null,
      customer,
      shippingAddress: Address.create({
        id: randomUUID(),
        customerId: customer.id,
        cep: input.shippingAddress.cep,
        street: input.shippingAddress.street,
        number: input.shippingAddress.number,
        complement: input.shippingAddress.complement ?? null,
        district: input.shippingAddress.district,
        city: input.shippingAddress.city,
        state: input.shippingAddress.state,
        reference: input.shippingAddress.reference ?? null
      }),
      shippingCents: shippingTable[input.shippingRegion],
      status: OrderStatus.CREATED
    });

    for (const item of items) {
      const product = await this.productRepository.findBySlug(item.productSlug);

      if (!product || !product.active) {
        throw new DomainError(`Produto indisponivel: ${item.productSlug}`);
      }

      const matchedVariant =
        item.variantId ? product.variants.find((variant) => variant.id === item.variantId) : null;

      if (item.variantId && (!matchedVariant || !matchedVariant.active)) {
        throw new DomainError(`Variacao indisponivel para ${product.slug}`);
      }

      const stock = product.stock;

      if (!stock) {
        throw new DomainError(`Produto indisponivel: ${item.productSlug}`);
      }

      if (!stock.unit.allowsFraction && !item.quantity.isInteger) {
        throw new DomainError(`A quantidade de ${item.productSlug} deve ser um numero inteiro.`);
      }

      if (item.quantity.milli > MAX_QUANTITY_PER_ORDER * 1000) {
        throw new DomainError(`Quantidade maxima por pedido para ${item.productSlug} e ${MAX_QUANTITY_PER_ORDER}.`);
      }

      order.addItem(
        OrderItem.create({
          id: randomUUID(),
          productId: product.id,
          productName: product.name,
          quantity: item.quantity,
          unitPriceCents: product.priceCents,
          unitAbbreviation: stock.unit.abbreviation,
          variantId: matchedVariant?.id ?? null
        })
      );
    }

    const paymentSession = await this.paymentGateway.createPayment({
      orderId: order.id,
      orderNumber: order.number,
      amountCents: order.totalCents,
      paymentMethod: input.paymentMethod,
      customer: {
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        document: customer.document
      },
      shippingAddress: {
        cep: order.shippingAddress.cep,
        street: order.shippingAddress.street,
        number: order.shippingAddress.number,
        complement: order.shippingAddress.complement,
        district: order.shippingAddress.district,
        city: order.shippingAddress.city,
        state: order.shippingAddress.state,
        reference: order.shippingAddress.reference
      },
      items: order.items.map((item) => ({
        productId: item.productId,
        productName: item.productName,
        quantity: item.quantity,
        unitAbbreviation: item.unitAbbreviation,
        unitPriceCents: item.unitPriceCents,
        totalCents: item.totalCents,
        variantId: item.variantId
      })),
      returnUrl: process.env.APP_URL ?? null,
      webhookUrl: process.env.APP_URL ? `${process.env.APP_URL}/api/payments/webhook` : null,
      metadata: {
        orderId: order.id,
        orderNumber: order.number,
        paymentMethod: input.paymentMethod
      }
    });

    order.payment = Payment.create({
      id: randomUUID(),
      orderId: order.id,
      method: input.paymentMethod,
      amountCents: order.totalCents,
      status: paymentSession.status,
      externalReference: paymentSession.externalReference,
      gatewayReference: paymentSession.gatewayReference,
      provider: paymentSession.provider,
      checkoutUrl: paymentSession.checkoutUrl,
      qrCodeText: paymentSession.qrCodeText,
      qrCodeBase64: paymentSession.qrCodeBase64,
      instructions: paymentSession.instructions,
      // Sem prazo do gateway, a reserva expira pelo TTL configurado (o agendamento devolve o estoque).
      expiresAt: paymentSession.expiresAt ?? reservationExpiresAt(new Date(), this.reservationTtl)
    });

    order.markAwaitingPayment();

    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.customerRepository.save(customer, tx);

      for (const item of items) {
        const product = await this.productRepository.findBySlug(item.productSlug);

        if (!product || !product.active) {
          throw new DomainError(`Produto indisponivel: ${item.productSlug}`);
        }

        const matchedVariant =
          item.variantId ? product.variants.find((variant) => variant.id === item.variantId) : null;

        if (item.variantId && (!matchedVariant || !matchedVariant.active)) {
          throw new DomainError(`Variacao indisponivel para ${product.slug}`);
        }

        await this.stockRepository.reserve(product.id, matchedVariant?.id ?? null, item.quantity, tx);
      }

      await this.orderRepository.save(order, tx);
    });

    return order;
  }

  private parseQuantity(value: number) {
    try {
      return Quantity.positive(value, { allowsFraction: true });
    } catch {
      throw new DomainError("A quantidade de cada item deve ser maior que zero e ter no maximo 3 casas decimais.");
    }
  }
}
