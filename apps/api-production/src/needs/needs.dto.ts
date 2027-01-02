import {
  IsIn, IsInt, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength
} from 'class-validator';

export class CreateNeedDto {
  @IsString()
  @MinLength(5)
  @MaxLength(10_000)
  description!: string;

  @IsOptional()
  @IsObject()
  location?: Record<string, unknown>;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  budgetMinor?: number;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Z]{3}$/)
  currency?: string;

  @IsOptional()
  @IsIn(['LOW', 'NORMAL', 'HIGH', 'URGENT', 'EMERGENCY'])
  urgency?: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT' | 'EMERGENCY';

  @IsOptional()
  @IsString()
  @MaxLength(64)
  originalLanguage?: string;
}

export class AddProviderAssignmentDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  serviceCategory!: string;

  @IsString()
  @Matches(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
  providerId!: string;

  @IsOptional()
  @IsIn(['FACILITATOR', 'AUTHORIZED_AGENT', 'RESELLER_OPERATOR'])
  contractingModel?: 'FACILITATOR' | 'AUTHORIZED_AGENT' | 'RESELLER_OPERATOR';

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  quoteMinor?: number;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Z]{3}$/)
  currency?: string;
}

export class TransitionMiddlemanshipCaseDto {
  @IsString()
  @IsIn(['REQUESTED','MATCHING','QUOTED','ACCEPTED','CONFIRMED','IN_PROGRESS','COMPLETED','SETTLED','CANCELLED','EXPIRED','DISPUTED','REFUND_PENDING','REFUNDED','FAILED','ON_HOLD'])
  status!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedVersion?: number;
}

export class ProviderAssignmentResponseDto {
  @IsString()
  @IsIn(['ACCEPTED', 'DECLINED'])
  status!: 'ACCEPTED' | 'DECLINED';
}
