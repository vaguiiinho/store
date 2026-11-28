import { IsNumber, NotEquals } from "class-validator";

export class AdjustStockDto {
  @IsNumber({ maxDecimalPlaces: 3, allowNaN: false, allowInfinity: false })
  @NotEquals(0)
  delta!: number;
}
