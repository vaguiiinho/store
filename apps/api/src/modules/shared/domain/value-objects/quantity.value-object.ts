import { DomainError } from "../errors/domain-error";

export const MAX_QUANTITY_MILLI = 999_999_999_999;
const MAX_QUANTITY_VALUE = MAX_QUANTITY_MILLI / 1000;

export type QuantityOptions = { allowsFraction: boolean; field?: string };

/** Quantidade com ate 3 casas decimais, guardada em milesimos inteiros (sem ponto flutuante nas contas). */
export class Quantity {
  private constructor(public readonly milli: number) {}

  /** Aceita >= 0. */
  static create(value: number, options: QuantityOptions) {
    const field = options.field ?? "Quantidade";

    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new DomainError(`${field} deve ser um numero valido.`);
    }

    if (value < 0) {
      throw new DomainError(`${field} nao pode ser negativa.`);
    }

    if (value > MAX_QUANTITY_VALUE) {
      throw new DomainError(`${field} excede o limite.`);
    }

    const text = String(value);
    if (/e/i.test(text)) {
      throw new DomainError(`${field} deve ter no maximo 3 casas decimais.`);
    }

    const [integerPart, fractionPart = ""] = text.split(".");
    if (fractionPart.length > 3) {
      throw new DomainError(`${field} deve ter no maximo 3 casas decimais.`);
    }

    const milli = Number(integerPart) * 1000 + Number(fractionPart.padEnd(3, "0"));
    if (milli > MAX_QUANTITY_MILLI) {
      throw new DomainError(`${field} excede o limite.`);
    }

    if (!options.allowsFraction && milli % 1000 !== 0) {
      throw new DomainError(`${field} deve ser um numero inteiro para esta unidade.`);
    }

    return new Quantity(milli);
  }

  /** Aceita > 0. */
  static positive(value: number, options: QuantityOptions) {
    const quantity = Quantity.create(value, options);

    if (quantity.milli === 0) {
      throw new DomainError(`${options.field ?? "Quantidade"} deve ser maior que zero.`);
    }

    return quantity;
  }

  static fromMilli(milli: number, field = "Quantidade") {
    if (!Number.isSafeInteger(milli) || milli < 0) {
      throw new DomainError(`${field} nao pode ser negativa.`);
    }

    if (milli > MAX_QUANTITY_MILLI) {
      throw new DomainError(`${field} excede o limite.`);
    }

    return new Quantity(milli);
  }

  /** Para a infraestrutura: "12.500" (Decimal(12,3) via toFixed(3)). Sem ponto flutuante. */
  static fromDecimalString(text: string, field = "Quantidade") {
    const match = /^(\d+)(?:\.(\d{1,3}))?$/.exec(text.trim());

    if (!match) {
      throw new DomainError(`${field} invalida.`);
    }

    return Quantity.fromMilli(Number(match[1]) * 1000 + Number((match[2] ?? "").padEnd(3, "0")), field);
  }

  static zero() {
    return new Quantity(0);
  }

  get value() {
    return this.milli / 1000;
  }

  get isInteger() {
    return this.milli % 1000 === 0;
  }

  add(other: Quantity) {
    return Quantity.fromMilli(this.milli + other.milli);
  }

  subtract(other: Quantity) {
    if (other.milli > this.milli) {
      throw new DomainError("Quantidade nao pode ser negativa.");
    }

    return new Quantity(this.milli - other.milli);
  }

  compare(other: Quantity) {
    return Math.sign(this.milli - other.milli);
  }

  min(other: Quantity) {
    return this.milli <= other.milli ? this : other;
  }

  equals(other: Quantity) {
    return this.milli === other.milli;
  }

  toDecimalString() {
    return `${Math.floor(this.milli / 1000)}.${String(this.milli % 1000).padStart(3, "0")}`;
  }
}
