import { DomainError } from "../../../shared/domain/errors/domain-error";
import { Quantity } from "../../../shared/domain/value-objects/quantity.value-object";
import { MeasurementUnit } from "./measurement-unit.entity";
import { EntityId } from "../../../shared/domain/value-objects/entity-id.value-object";
import { MAX_QUANTITY_PER_ORDER } from "../stock-limits";

export type StockProps = {
  id?: string;
  productId: string;
  variantId?: string | null;
  availableQuantity?: Quantity | number;
  reservedQuantity?: Quantity | number;
  unit: MeasurementUnit;
};

function toQuantity(value: Quantity | number | undefined, field: string) {
  if (value instanceof Quantity) return value;
  // Reconstituicao: valida so sinal e 3 casas (a regra de inteiro depende da unidade, ver D3).
  return Quantity.create(value ?? 0, { allowsFraction: true, field });
}

export class Stock {
  constructor(
    public readonly id: string,
    public readonly productId: string,
    public readonly variantId: string | null = null,
    private availableQty: Quantity = Quantity.zero(),
    private reservedQty: Quantity = Quantity.zero(),
    public unit: MeasurementUnit
  ) {}

  static create(props: StockProps) {
    return new Stock(
      EntityId.create(props.id, "ID do estoque").value,
      EntityId.create(props.productId, "ID do produto do estoque").value,
      props.variantId ? EntityId.create(props.variantId, "ID da variacao do estoque").value : null,
      toQuantity(props.availableQuantity, "Estoque disponivel"),
      toQuantity(props.reservedQuantity, "Estoque reservado"),
      props.unit
    );
  }

  /** Estoque novo (0/0): a unidade precisa estar ativa. */
  static open(props: { id?: string; productId: string; unit: MeasurementUnit }) {
    props.unit.ensureAssignable();
    return Stock.create({ id: props.id, productId: props.productId, unit: props.unit });
  }

  changeUnit(unit: MeasurementUnit) {
    if (unit.id === this.unit.id) {
      return;
    }

    unit.ensureAssignable();

    if (!unit.allowsFraction && (!this.availableQty.isInteger || !this.reservedQty.isInteger)) {
      throw new DomainError(
        "Estoque possui quantidade fracionada. Ajuste para um valor inteiro antes de trocar para esta unidade."
      );
    }

    this.unit = unit;
  }

  get availableQuantity() {
    return this.availableQty;
  }

  get reservedQuantity() {
    return this.reservedQty;
  }

  get available() {
    return this.availableQty.value;
  }

  get reserved() {
    return this.reservedQty.value;
  }

  get inStock() {
    return this.availableQty.milli > 0;
  }

  /** Quantidade positiva valida para a unidade atual (inteira quando a unidade nao permite fracao). */
  quantityFor(value: number, field = "Quantidade") {
    return Quantity.positive(value, { allowsFraction: this.unit.allowsFraction, field });
  }

  maxPerOrder() {
    return this.availableQty.min(Quantity.fromMilli(MAX_QUANTITY_PER_ORDER * 1000)).value;
  }

  reserve(quantity: Quantity | number) {
    const amount = this.validated(quantity, "Quantidade de reserva");

    if (this.availableQty.compare(amount) < 0) {
      throw new DomainError("Estoque insuficiente para reserva.");
    }

    this.availableQty = this.availableQty.subtract(amount);
    this.reservedQty = this.reservedQty.add(amount);
  }

  release(quantity: Quantity | number) {
    const amount = this.validated(quantity, "Quantidade de liberacao");

    if (this.reservedQty.compare(amount) < 0) {
      throw new DomainError("Nao ha estoque reservado suficiente.");
    }

    this.availableQty = this.availableQty.add(amount);
    this.reservedQty = this.reservedQty.subtract(amount);
  }

  /** Baixa definitiva de uma reserva (pedido pago): sai do reservado sem voltar ao disponivel. */
  consume(quantity: Quantity | number) {
    const amount = this.validated(quantity, "Quantidade de baixa");

    if (this.reservedQty.compare(amount) < 0) {
      throw new DomainError("Nao ha estoque reservado suficiente.");
    }

    this.reservedQty = this.reservedQty.subtract(amount);
  }

  adjustAvailable(delta: number) {
    if (delta === 0) throw new DomainError("Ajuste de estoque deve ser diferente de zero.");

    const amount = this.quantityFor(Math.abs(delta), "Ajuste de estoque");

    if (delta < 0) {
      if (this.availableQty.compare(amount) < 0) throw new DomainError("Estoque insuficiente para esta retirada.");
      this.availableQty = this.availableQty.subtract(amount);
      return;
    }

    this.availableQty = this.availableQty.add(amount);
  }

  private validated(quantity: Quantity | number, field: string) {
    const amount = typeof quantity === "number" ? this.quantityFor(quantity, field) : quantity;

    if (amount.milli === 0) throw new DomainError(`${field} deve ser maior que zero.`);
    if (!this.unit.allowsFraction && !amount.isInteger) {
      throw new DomainError(`${field} deve ser um numero inteiro para esta unidade.`);
    }

    return amount;
  }
}
