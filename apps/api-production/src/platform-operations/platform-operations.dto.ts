import {
  ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn,
  IsISO8601, IsOptional, IsString, IsUUID, MaxLength, MinLength
} from 'class-validator';

const PARTNER_TYPES = ['TRAVEL_AGENT','INSURER','HEALTHCARE_PROVIDER','WORKSHOP','SUPPLIER','TRAINING_PROVIDER','RECRUITER','PROPERTY_AGENT','TELEPHONY_PROVIDER','OTHER'];
const PARTNER_DIVISIONS = ['HOME_SERVICES','AUTOMOTIVE','DELIVERY','TRAVEL','POOL_PASSENGER','POOL_GOODS','INSURANCE','HEALTHCARE','TRAINING','RECRUITMENT','REAL_ESTATE','EVENTS','DAILY_NEEDS','OTHER'];
const VERIFICATION_TYPES = ['IDENTITY','SKILL','PROFESSIONAL_LICENSE','BUSINESS_REGISTRATION','BANK_ACCOUNT','VEHICLE_DOCUMENT'];
const SUBJECT_TYPES = ['USER','BUSINESS','PARTNER'];
const SUPPORT_STATUSES = ['OPEN','IN_REVIEW','WAITING_FOR_USER','WAITING_FOR_PARTNER','RESOLVED','CLOSED'];
const SAFETY_STATUSES = ['REPORTED','ACKNOWLEDGED','SAFETY_REVIEW','REFERRED_TO_EMERGENCY_SERVICES','FOLLOW_UP','CLOSED'];

export class PartnerApplicationDto {
  @IsString() @IsIn(PARTNER_TYPES) partnerType!: string;
  @IsString() @MinLength(2) @MaxLength(140) displayName!: string;
  @IsOptional() @IsString() @MaxLength(80) registrationType?: string;
  @IsOptional() @IsString() @MaxLength(12) regionCode?: string;
  @IsOptional() @IsString() @MaxLength(800) description?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(8) @ArrayUnique() @IsString({ each: true }) @IsIn(PARTNER_DIVISIONS, { each: true }) divisions!: string[];
}

export class PartnerReviewDto {
  @IsString() @IsIn(['PENDING_REVIEW','VERIFIED','ACTIVE','REJECTED','SUSPENDED']) status!: string;
  @IsString() @MinLength(20) @MaxLength(1000) reviewNote!: string;
  @IsOptional() @IsBoolean() authorizationConfirmed?: boolean;
}

export class VerificationRequestDto {
  @IsOptional() @IsString() @IsIn(SUBJECT_TYPES) subjectType?: string;
  @IsOptional() @IsUUID() subjectId?: string;
  @IsString() @IsIn(VERIFICATION_TYPES) verificationType!: string;
  @IsOptional() @IsString() @MaxLength(220) evidenceReference?: string;
}

export class VerificationDecisionDto {
  @IsString() @IsIn(['NEEDS_MORE_INFO','VERIFIED','REJECTED','EXPIRED']) status!: string;
  @IsString() @MinLength(12) @MaxLength(1000) reviewNote!: string;
  @IsOptional() @IsBoolean() evidenceChecked?: boolean;
}

export class CreateSupportCaseDto {
  @IsOptional() @IsUUID() bookingId?: string;
  @IsOptional() @IsString() @MaxLength(40) divisionCode?: string;
  @IsOptional() @IsString() @MaxLength(50) caseType?: string;
  @IsString() @MinLength(2) @MaxLength(140) subject!: string;
  @IsString() @MinLength(4) @MaxLength(4000) description!: string;
  @IsOptional() @IsString() @IsIn(['LOW','NORMAL','HIGH','URGENT']) priority?: string;
}

export class SupportMessageDto {
  @IsString() @MinLength(1) @MaxLength(4000) body!: string;
  @IsOptional() @IsBoolean() internal?: boolean;
}

export class SupportReviewDto {
  @IsString() @IsIn(SUPPORT_STATUSES) status!: string;
  @IsOptional() @IsString() @MaxLength(1200) resolutionSummary?: string;
}

export class CreateSafetyIncidentDto {
  @IsOptional() @IsUUID() bookingId?: string;
  @IsOptional() @IsString() @MaxLength(40) divisionCode?: string;
  @IsString() @IsIn(['INJURY','ROAD_ACCIDENT','HARASSMENT','THREAT','THEFT','PROPERTY_DAMAGE','UNSAFE_WORK','MEDICAL_EMERGENCY','OTHER']) incidentType!: string;
  @IsOptional() @IsString() @IsIn(['LOW','MEDIUM','HIGH','CRITICAL']) severity?: string;
  @IsOptional() @IsISO8601() occurredAt?: string;
  @IsString() @MinLength(4) @MaxLength(4000) details!: string;
  @IsOptional() @IsString() @MaxLength(500) location?: string;
  @IsOptional() @IsBoolean() immediateAssistanceRequested?: boolean;
}

export class SafetyReviewDto {
  @IsString() @IsIn(SAFETY_STATUSES) status!: string;
  @IsString() @MinLength(8) @MaxLength(800) note!: string;
}

export class SetConsentDto {
  @IsBoolean() granted!: boolean;
  @IsString() @MinLength(7) @MaxLength(40) noticeVersion!: string;
}

export class CreatePrivacyRequestDto {
  @IsString() @IsIn(['DATA_EXPORT','ACCOUNT_DELETION']) requestType!: string;
  @IsOptional() @IsString() @MaxLength(1000) reason?: string;
}

export class PrivacyReviewDto {
  @IsString() @IsIn(['IN_REVIEW','ON_HOLD_LEGAL_RETENTION','APPROVED_FOR_ERASURE','FULFILLED','REJECTED']) status!: string;
  @IsString() @MinLength(12) @MaxLength(1200) resolutionNote!: string;
}
