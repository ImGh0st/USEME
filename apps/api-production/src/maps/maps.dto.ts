import { Type } from 'class-transformer';
import {
  Equals, IsBoolean, IsEnum, IsNumber, IsOptional, IsString, Max, MaxLength, Min
} from 'class-validator';

export enum MapsTravelMode {
  DRIVE = 'DRIVE',
  TWO_WHEELER = 'TWO_WHEELER',
  WALK = 'WALK',
  BICYCLE = 'BICYCLE',
  TRANSIT = 'TRANSIT'
}

export class ComputeRouteDto {
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 7 })
  @Min(-90)
  @Max(90)
  originLat!: number;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 7 })
  @Min(-180)
  @Max(180)
  originLng!: number;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 7 })
  @Min(-90)
  @Max(90)
  destinationLat!: number;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 7 })
  @Min(-180)
  @Max(180)
  destinationLng!: number;

  @IsEnum(MapsTravelMode)
  travelMode!: MapsTravelMode;

  @Equals(true, { message: 'Explicit consent to share these location coordinates with Google Maps is required.' })
  consentToShareLocationWithGoogle!: true;

  @IsOptional()
  @IsBoolean()
  avoidTolls?: boolean;

  @IsOptional()
  @IsBoolean()
  avoidHighways?: boolean;

  @IsOptional()
  @IsBoolean()
  avoidFerries?: boolean;

  @IsOptional()
  @IsBoolean()
  computeAlternativeRoutes?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  languageCode?: string;
}
