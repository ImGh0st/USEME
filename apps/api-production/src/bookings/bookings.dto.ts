import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional,
  IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateBookingDto {
  @IsUUID()
  categoryId!: string;

  @IsString()
  @MinLength(5)
  @MaxLength(120)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsString()
  @MinLength(5)
  @MaxLength(300)
  serviceAddress!: string;

  @IsOptional()
  @IsIn(['LOW', 'NORMAL', 'HIGH', 'EMERGENCY'])
  urgency?: 'LOW' | 'NORMAL' | 'HIGH' | 'EMERGENCY';
}

export class QuoteLineItemDto {
  @IsIn(['INSPECTION', 'LABOUR', 'PARTS', 'TRAVEL', 'TAX', 'OTHER'])
  itemType!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(160)
  description!: string;

  @IsInt()
  @Min(1)
  @Max(100000000)
  amountMinor!: number;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Z]{3}$/)
  currency?: string;
}

export class CreateQuoteDto {
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z]{3}$/)
  currency?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(8)
  @ValidateNested({ each: true })
  @Type(() => QuoteLineItemDto)
  lineItems!: QuoteLineItemDto[];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  message?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10080)
  estimatedMinMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10080)
  estimatedMaxMinutes?: number;
}

export class SelectQuoteDto {
  @IsUUID()
  offerId!: string;
}

export class BookingTransitionDto {
  @IsIn(['EN_ROUTE', 'ARRIVED', 'INSPECTION', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'])
  nextStatus!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
