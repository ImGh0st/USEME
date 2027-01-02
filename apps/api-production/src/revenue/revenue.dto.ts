import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export class UpdateRevenueRuleDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3000)
  providerCommissionBps?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000000)
  customerFeePaise?: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  collectionMode?: string;

  @IsBoolean()
  enabled!: boolean;

  @IsString()
  @MinLength(20)
  @MaxLength(1000)
  disclosure!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  authorizationNote?: string;

  @IsOptional()
  @IsBoolean()
  poolingAuthorityConfirmed?: boolean;

  @IsOptional()
  @IsBoolean()
  partnerFeeAuthorizationConfirmed?: boolean;
}
