import { IsBoolean, IsIn, IsISO8601, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
export class WorkerProtectionInterestDto { @IsIn(['WORK_ACCIDENT','HEALTH_INSURANCE','FAMILY_HEALTH']) productCode!: string; @IsBoolean() consent!: boolean; }
export class WorkerIncidentDto {
  @IsIn(['WORK_INJURY','ROAD_ACCIDENT','MEDICAL_EMERGENCY','NEAR_MISS','HARASSMENT_OR_THREAT','OTHER']) incidentType!: string;
  @IsISO8601() occurredAt!: string;
  @IsString() @MinLength(5) @MaxLength(2000) description!: string;
  @IsOptional() @IsString() @MaxLength(240) locationText?: string;
  @IsOptional() @IsString() @MaxLength(80) bookingId?: string;
  @IsOptional() @IsBoolean() assistanceRequired?: boolean;
}
export class WorkerSupportRequestDto { @IsOptional() @IsIn(['INSURANCE_GUIDANCE','MEDICAL_EXPENSE_SUPPORT','DOCUMENT_CHECKLIST','APPEAL_GUIDANCE']) caseType?: string; }
export class WorkerIncidentReviewDto { @IsIn(['REPORTED_TO_USEME','SAFETY_REVIEW','SUPPORT_CONTACTED','CLOSED']) status!: string; }
export class WorkerSupportReviewDto {
  @IsIn(['PENDING_HUMAN_REVIEW','IN_PROGRESS','WAITING_FOR_WORKER','RESOLVED','CLOSED']) status!: string;
  @IsOptional() @IsString() @MaxLength(1200) resolutionNote?: string;
}