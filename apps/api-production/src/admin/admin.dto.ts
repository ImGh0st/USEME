import { IsBoolean, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreateCategoryDto {
  @IsString()
  @MinLength(2)
  @MaxLength(90)
  name!: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9-]{2,90}$/)
  slug?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  icon?: string;

  @IsOptional()
  @IsUUID()
  parentId?: string;

  @IsOptional()
  @IsInt()
  @Min(-10000)
  @Max(100000)
  sortOrder?: number;
}

export class SetCategoryActiveDto {
  @IsBoolean()
  active!: boolean;
}

export class SetCategoryLaunchStatusDto {
  @IsString()
  @Matches(/^(AVAILABLE|VERIFICATION_REQUIRED|LICENSE_REQUIRED|PARTNER_REQUIRED|REGION_REVIEW_REQUIRED|CATEGORY|DISABLED)$/)
  launchStatus!: string;

  @IsString()
  @MinLength(20)
  @MaxLength(1000)
  reviewNote!: string;
}

export class UpdateCategoryInterestDto {
  @IsString()
  @Matches(/^(OPEN|CONTACTED|RESOLVED)$/)
  status!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(500)
  note!: string;
}

export class SetReviewStatusDto {
  @IsString()
  @Matches(/^(PUBLISHED|HIDDEN|PENDING)$/)
  status!: string;
}
