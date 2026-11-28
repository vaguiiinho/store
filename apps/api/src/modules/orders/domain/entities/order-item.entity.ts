import { DomainError } from "../../../shared/domain/errors/domain-error";
import { EntityId } from "../../../shared/domain/value-objects/entity-id.value-object";
import { Money } from "../../../shared/domain/value-objects/money.value-object";
import { Quantity } from "../../../shared/domain/value-objects/quantity.value-object";
import { RequiredText } from "../../../shared/domain/value-objects/required-text.value-object";

export type OrderItemProps = {
  id?: string;
  productId: string;
  productName: string;
  quantity: number | Quantity;
  unitPriceCents: number;
  unitAbbreviation: string;
  variantId?: string | null;
};

export class OrderItem {
  constructor(
    public readonly id: string,
    public readonly productId: string,
    public readonly productName: string,
    public readonly quantityValue: Quantity,
    public unitPriceCents: number,
    public readonly unitAbbreviation: string,
    public readonly variantId: string | null = null
  ) {}

  static create(props: OrderItemProps) {
    // O vinculo da fracao com a unidade do estoque e validado em create-order.
    const quantity =
      props.quantity instanceof Quantity
        ? props.quantity
        : Quantity.create(props.quantity, { allowsFraction: true, field: "Quantidade do item do pedido" });

    if (quantity.milli === 0) {
      throw new DomainError("Quantidade do item do pedido deve ser maior que zero.");
    }

    return new OrderItem(
      EntityId.create(props.id, "ID do item do pedido").value,
      EntityId.create(props.productId, "ID do produto").value,
      RequiredText.create(props.productName, "Nome do produto").value,
      quantity,
      Money.create(props.unitPriceCents, "Preco do item do pedido").cents,
      RequiredText.create(props.unitAbbreviation, "Sigla da unidade do item").value,
      props.variantId ? EntityId.create(props.variantId, "ID da variacao").value : null
    );
  }

  /** Quantidade decimal (ate 3 casas) para saidas JSON. */
  get quantity() {
    return this.quantityValue.value;
  }

  get totalCents() {
    return Money.create(this.unitPriceCents).multiplyByQuantity(this.quantityValue).cents;
  }
}
