import { DomainError } from "../../../shared/domain/errors/domain-error";
import { EntityId } from "../../../shared/domain/value-objects/entity-id.value-object";
import { ShortName } from "../../../shared/domain/value-objects/short-name.value-object";
import { UnitAbbreviation } from "../value-objects/unit-abbreviation.value-object";

export type MeasurementUnitProps = {
  id?: string;
  name: string;
  abbreviation: string;
  active?: boolean;
  allowsFraction?: boolean;
};

export class MeasurementUnit {
  constructor(
    public readonly id: string,
    public name: string,
    public abbreviation: string,
    public active = true,
    public allowsFraction = false
  ) {}

  static create(props: MeasurementUnitProps) {
    return new MeasurementUnit(
      EntityId.create(props.id, "ID da unidade de medida").value,
      ShortName.create(props.name, "Nome da unidade").value,
      UnitAbbreviation.create(props.abbreviation).value,
      props.active ?? true,
      props.allowsFraction ?? false
    );
  }

  rename(name: string, abbreviation: string) {
    this.name = ShortName.create(name, "Nome da unidade").value;
    this.abbreviation = UnitAbbreviation.create(abbreviation).value;
  }

  allowFraction() {
    this.allowsFraction = true;
  }

  /** Bloqueado enquanto houver estoques com quantidade fracionada nesta unidade. */
  disallowFraction(fractionalStockCount: number) {
    if (fractionalStockCount > 0) {
      throw new DomainError(
        "Ha estoques com quantidade fracionada nesta unidade. Ajuste-os antes de desativar fracoes."
      );
    }

    this.allowsFraction = false;
  }

  activate() {
    this.active = true;
  }

  deactivate() {
    this.active = false;
  }

  ensureAssignable() {
    if (!this.active) {
      throw new DomainError("Unidade de medida inativa.");
    }
  }
}
