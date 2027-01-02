import {
  IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID,
  Matches, Max, MaxLength, Min, MinLength
} from 'class-validator';

const VEHICLES = ['MOTORCYCLE','SCOOTER','AUTO_RICKSHAW','CAR','SUV','ELECTRIC_CAR','VAN','MINIBUS','BUS','PICKUP','TRUCK','TRACTOR','AGRICULTURAL_MACHINE','CONSTRUCTION_MACHINE','OTHER'];
const USAGE_TYPES = ['PRIVATE_NON_TRANSPORT','COMMERCIAL_TRANSPORT','AGRICULTURAL','CONSTRUCTION'];
const DOCUMENT_TYPES = ['DRIVER_LICENCE','REGISTRATION','MOTOR_INSURANCE','PERMIT','FITNESS','PUC','STATE_POOL_AUTHORIZATION','GOODS_CARRIAGE_PERMIT','GOODS_IN_TRANSIT_INSURANCE'];

export class CreatePoolVehicleDto {
  @IsIn(VEHICLES) vehicleClass!: string;
  @IsIn(USAGE_TYPES) usageType!: string;
  @IsString() @MinLength(8) @MaxLength(16) registrationNumber!: string;
  @IsOptional() @IsInt() @Min(1) @Max(80) seatCapacity?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100000) payloadCapacityKg?: number;
}

export class SubmitPoolVehicleDocumentDto {
  @IsIn(DOCUMENT_TYPES) documentType!: string;
  @IsString() @MaxLength(72) @Matches(/^vault:\/\/[A-Za-z0-9/_-]{10,52}$/)
  privateVaultReference!: string;
  @IsOptional() @IsISO8601() expiresAt?: string;
}

export class ReviewPoolVehicleDocumentDto {
  @IsIn(['VERIFIED','REJECTED','EXPIRED']) status!: string;
  @IsString() @MinLength(8) @MaxLength(1000) reviewNote!: string;
  @IsOptional() @IsBoolean() evidenceChecked?: boolean;
}

export class UpdatePoolMarketRuleDto {
  @IsIn(['DISABLED','PENDING_LEGAL_REVIEW','PENDING_AUTHORIZATION','ACTIVE','SUSPENDED'])
  status!: string;
  @IsOptional() @IsIn(['DIRECT_AGGREGATOR','INTEROPERABLE_NETWORK'])
  operatingMode?: string;
  @IsOptional() @IsString() @MaxLength(160) legalReviewReference?: string;
  @IsOptional() @IsString() @MaxLength(160) transportAuthorityReference?: string;
  @IsOptional() @IsString() @MaxLength(160) aggregatorLicenceReference?: string;
  @IsOptional() @IsString() @MaxLength(160) insuranceReviewReference?: string;
  @IsString() @MaxLength(1000) reviewNote!: string;
  @IsOptional() @IsBoolean() evidenceChecked?: boolean;
}

export class CreatePoolTripDto {
  @IsIn(['PASSENGER','GOODS']) poolKind!: string;
  @IsUUID() vehicleId!: string;
  @IsString() @Matches(/^[A-Z]{2}-[A-Z0-9]{2,5}$/) regionCode!: string;
  @IsString() @MinLength(2) @MaxLength(140) originArea!: string;
  @IsString() @MinLength(2) @MaxLength(140) destinationArea!: string;
  @IsISO8601() departureAt!: string;
  @IsOptional() @IsString() @MaxLength(500) notes?: string;
  @IsIn(['COST_SHARE','REGULATED_FARE','COMMERCIAL_QUOTE']) contributionMode!: string;
  @IsInt() @Min(100) @Max(10000000000) contributionAmountPaise!: number;
  @IsOptional() @IsInt() @Min(0) @Max(10000000000) estimatedTripCostPaise?: number;
  @IsOptional() @IsInt() @Min(1) @Max(80) seatsOffered?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100000) cargoCapacityKg?: number;
}

export class JoinPoolTripDto {
  @IsInt() @Min(1) @Max(100000) quantity!: number;
  @IsOptional() @IsString() @MaxLength(500) message?: string;
}

export class RespondPoolJoinRequestDto {
  @IsIn(['ACCEPT','REJECT']) decision!: string;
}

export class CancelPoolTripDto {
  @IsString() @MinLength(4) @MaxLength(300) reason!: string;
}
