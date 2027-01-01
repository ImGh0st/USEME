import { IsObject, IsOptional, IsString, Length, MaxLength } from 'class-validator';

export class RegionalPreferencesDto {
  @IsOptional()
  @IsString()
  @Length(2, 2)
  countryCode?: string;

  @IsOptional()
  @IsString()
  @Length(2, 64)
  locale?: string;

  @IsOptional()
  @IsString()
  @Length(3, 3)
  currency?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  timeZone?: string;

  @IsOptional()
  @IsObject()
  languageProfile?: Record<string, unknown>;
}
