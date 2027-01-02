import { IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreateTravelRequestDto {
  @IsIn(['TRAIN', 'BUS', 'FLIGHT'])
  travelMode!: string;

  @IsString() @MinLength(2) @MaxLength(120)
  origin!: string;

  @IsString() @MinLength(2) @MaxLength(120)
  destination!: string;

  @Matches(/^\\d{4}-\\d{2}-\\d{2}$/)
  departureDate!: string;

  @IsOptional()
  @Matches(/^\\d{4}-\\d{2}-\\d{2}$/)
  returnDate?: string;

  @IsOptional() @IsInt() @Min(1) @Max(9)
  adults?: number;

  @IsOptional() @IsInt() @Min(0) @Max(8)
  children?: number;

  @IsOptional() @IsString() @MaxLength(800)
  notes?: string;

  @IsBoolean()
  shareWithVerifiedAgencies!: boolean;
}

export class RegisterTravelAgencyDto {
  @IsString() @MinLength(2) @MaxLength(140)
  agencyName!: string;

  @IsString() @MinLength(2) @MaxLength(80)
  registrationType!: string;

  @IsString() @MinLength(3) @MaxLength(100)
  licenseReference!: string;
}

export class SubmitTravelOfferDto {
  @IsString() @MinLength(3) @MaxLength(60)
  partnerCode!: string;

  @IsString() @MinLength(5) @MaxLength(1000)
  summary!: string;

  @IsInt() @Min(1) @Max(10000000000)
  farePaise!: number;

  @IsOptional() @IsInt() @Min(0) @Max(10000000000)
  taxesPaise?: number;

  @IsOptional() @IsInt() @Min(0) @Max(10000000000)
  serviceFeePaise?: number;

  @IsISO8601()
  availabilityCheckedAt!: string;

  @IsISO8601()
  validUntil!: string;

  @IsString() @MinLength(5) @MaxLength(1000)
  cancellationSummary!: string;
}

export class SelectTravelOfferDto {
  @IsUUID()
  offerId!: string;
}

export class ConfirmExternalBookingDto {
  @IsString() @MinLength(3) @MaxLength(100)
  bookingReference!: string;
}

export class CreateTravelSupportCaseDto {
  @IsIn(['CHANGE', 'CANCELLATION', 'REFUND', 'TICKET_CORRECTION', 'OTHER'])
  caseType!: string;

  @IsString() @MinLength(5) @MaxLength(1000)
  description!: string;
}

export class VerifyTravelAgencyDto {
  @IsIn(['PENDING_REVIEW', 'VERIFIED', 'REJECTED', 'SUSPENDED'])
  status!: string;

  @IsOptional() @IsString() @MaxLength(1000)
  verificationNote?: string;
}

export class UpdateTravelPartnerDto {
  @IsIn(['PARTNER_REQUIRED', 'PENDING_REVIEW', 'ACTIVE', 'SUSPENDED'])
  status!: string;

  @IsOptional() @IsString() @MaxLength(500)
  statusNote?: string;

  @IsOptional() @IsBoolean()
  authorizationConfirmed?: boolean;
}

export class UpdateTravelSupportCaseDto {
  @IsIn(['OPEN', 'IN_REVIEW', 'WAITING_FOR_PARTNER', 'RESOLVED', 'REJECTED'])
  status!: string;

  @IsOptional() @IsString() @MaxLength(1200)
  resolutionNote?: string;
}
