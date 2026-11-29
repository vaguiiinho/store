import { Address } from "./address.entity";
import { Customer } from "./customer.entity";
import { OrderItem } from "./order-item.entity";
import { Payment } from "./payment.entity";
import { DomainError } from "../../../shared/domain/errors/domain-error";
import { EntityId } from "../../../shared/domain/value-objects/entity-id.value-object";
import { Money } from "../../../shared/domain/value-objects/money.value-object";
import { RequiredText } from "../../../shared/domain/value-objects/required-text.value-object";

export enum OrderStatus {
  CREATED = "CREATED",
  AWAITING_PAYMENT = "AWAITING_PAYMENT",
  PAID = "PAID",
  PREPARING = "PREPARING",
  SHIPPED = "SHIPPED",
  DELIVERED = "DELIVERED",
  CANCELLED = "CANCELLED"
}

export type OrderStockEffect = "release" | "consume" | "none";

export const PENDING_PAYMENT_ORDER_STATUSES: readonly OrderStatus[] = Object.freeze([OrderStatus.CREATED, OrderStatus.AWAITING_PAYMENT]);
export const IN_PROGRESS_ORDER_STATUSES: readonly OrderStatus[] = Object.freeze([OrderStatus.PAID, OrderStatus.PREPARING, OrderStatus.SHIPPED]);
export const REVENUE_ORDER_STATUSES: readonly OrderStatus[] = Object.freeze([
  OrderStatus.PAID,
  OrderStatus.PREPARING,
  OrderStatus.SHIPPED,
  OrderStatus.DELIVERED
]);

export type OrderProps = {
  id?: string;
  number: string;
  customerId?: string | null;
  userId?: string | null;
  shippingAddress: Address;
  items?: OrderItem[];
  subtotalCents?: number;
  shippingCents?: number;
  status?: OrderStatus;
  payment?: Payment | null;
  customer?: Customer | null;
  createdAt?: Date;
};

export class Order {
  constructor(
    public readonly id: string,
    public number: string,
    public readonly shippingAddress: Address,
    public customerId: string | null = null,
    public items: OrderItem[] = [],
    public subtotalCents = 0,
    public shippingCents = 0,
    public status: OrderStatus = OrderStatus.CREATED,
    public payment: Payment | null = null,
    public customer: Customer | null = null,
    public readonly createdAt: Date = new Date(),
    public readonly userId: string | null = null
  ) {}

  static create(props: OrderProps) {
    if (props.status && !Object.values(OrderStatus).includes(props.status)) throw new DomainError("Status do pedido invalido.");

    const order = new Order(
      EntityId.create(props.id, "ID do pedido").value,
      RequiredText.create(props.number, "Numero do pedido").value,
      props.shippingAddress,
      props.customerId ? EntityId.create(props.customerId, "ID do cliente").value : null,
      props.items ?? [],
      Money.create(props.subtotalCents ?? 0, "Subtotal do pedido").cents,
      Money.create(props.shippingCents ?? 0, "Frete do pedido").cents,
      props.status ?? OrderStatus.CREATED,
      props.payment ?? null,
      props.customer ?? null,
      props.createdAt ?? new Date(),
      props.userId ? EntityId.create(props.userId, "ID do usuario").value : null
    );

    order.recalculateTotals();
    return order;
  }

  addItem(item: OrderItem) {
    if (this.status !== OrderStatus.CREATED) {
      throw new DomainError("Nao e possivel alterar itens de um pedido iniciado.");
    }

    const duplicate = this.items.some(
      (current) => current.productId === item.productId && current.variantId === item.variantId
    );

    if (duplicate) {
      throw new DomainError("Um produto so pode aparecer uma vez no pedido.");
    }

    this.items.push(item);
    this.recalculateTotals();
  }

  recalculateTotals() {
    this.subtotalCents = this.items.reduce(
      (sum, item) => sum + item.totalCents,
      0
    );
  }

  get totalCents() {
    return this.subtotalCents + this.shippingCents;
  }

  /** Pedido ainda segura estoque reservado (nao pago e nao cancelado). */
  get holdsReservation() {
    return PENDING_PAYMENT_ORDER_STATUSES.includes(this.status);
  }

  markAwaitingPayment() {
    this.status = OrderStatus.AWAITING_PAYMENT;
  }

  markPaid() {
    this.status = OrderStatus.PAID;
  }

  cancel() {
    if (this.status === OrderStatus.PAID) {
      throw new DomainError("Um pedido pago nao pode ser cancelado por este fluxo.");
    }

    this.status = OrderStatus.CANCELLED;
  }

  /**
   * Troca de status e devolve o efeito no estoque reservado:
   * - pendente -> cancelado: "release" (volta ao disponivel);
   * - pendente -> pago/em preparo/enviado/entregue: "consume" (baixa da reserva);
   * - demais: "none". Nao permite reabrir cancelado nem voltar a pendente.
   */
  changeStatus(status: OrderStatus): OrderStockEffect {
    if (status === this.status) return "none";

    if (this.status === OrderStatus.CANCELLED) {
      throw new DomainError("Pedido cancelado nao pode ser reaberto.");
    }

    const holding = this.holdsReservation;

    if (PENDING_PAYMENT_ORDER_STATUSES.includes(status)) {
      if (!holding) throw new DomainError("Pedido ja confirmado nao pode voltar a aguardar pagamento.");
      this.status = status;
      return "none";
    }

    if (status === OrderStatus.CANCELLED) {
      this.cancel();
      return holding ? "release" : "none";
    }

    this.status = status;
    return holding ? "consume" : "none";
  }
}
