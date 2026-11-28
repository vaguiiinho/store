import { DomainError } from "../errors/domain-error";
import { Quantity } from "./quantity.value-object";

export class Money {
  private constructor(public readonly cents: number) {}

  static create(cents: number, field = "Valor") {
    if (!Number.isInteger(cents) || cents < 0) {
      throw new DomainError(`${field} deve ser informado em centavos e nao pode ser negativo.`);
    }

    return new Money(cents);
  }

  /** Preco por unidade x quantidade, arredondado meio para cima por item (aritmetica inteira). */
  multiplyByQuantity(quantity: Quantity) {
    const scaled = this.cents * quantity.milli + 500;

    if (!Number.isSafeInteger(scaled)) {
      throw new DomainError("Total excede o limite.");
    }

    return Money.create(Math.floor(scaled / 1000), "Total");
  }
}
