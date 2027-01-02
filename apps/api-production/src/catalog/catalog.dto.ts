import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateCategoryInterestDto {
  @IsUUID()
  categoryId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
