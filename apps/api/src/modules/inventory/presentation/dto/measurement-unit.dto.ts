import { IsBoolean, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from "class-validator";

export class CreateMeasurementUnitDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name!: string;

  @IsString()
  @IsNotEmpty()
  abbreviation!: string;

  @IsOptional()
  @IsBoolean()
  allowsFraction?: boolean;
}

export class UpdateMeasurementUnitDto extends CreateMeasurementUnitDto {
  @IsBoolean()
  active!: boolean;
}

export class ChangeStockUnitDto {
  @IsUUID("4")
  unitId!: string;
}
