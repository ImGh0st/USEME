import { IsBoolean, IsEmail, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class SubmitContentRightsReportDto {
  @IsString() @IsIn(['COPYRIGHT', 'TRADEMARK', 'OTHER_IP'])
  reportType!: string;

  @IsString() @MinLength(2) @MaxLength(140)
  claimantName!: string;

  @IsEmail() @MaxLength(254)
  claimantEmail!: string;

  @IsOptional() @IsString() @MaxLength(32)
  claimantPhone?: string;

  @IsString() @MinLength(8) @MaxLength(2000)
  workDescription!: string;

  @IsString() @MinLength(4) @MaxLength(1000)
  reportedContentUrl!: string;

  @IsOptional() @IsString() @MaxLength(1000)
  originalWorkUrl?: string;

  @IsString() @MinLength(4) @MaxLength(500)
  rightsBasis!: string;

  @IsOptional() @IsString() @MaxLength(500)
  agentRelationship?: string;

  @IsOptional() @IsString() @MaxLength(2000)
  referenceEvidence?: string;

  @IsOptional() @IsBoolean()
  isAuthorizedAgent?: boolean;

  @IsBoolean()
  authorityConfirmed!: boolean;

  @IsBoolean()
  goodFaithConfirmed!: boolean;

  @IsBoolean()
  accuracyConfirmed!: boolean;
}

export class ReviewContentRightsReportDto {
  @IsString()
  @IsIn(['RECEIVED', 'UNDER_REVIEW', 'INFO_REQUESTED', 'ACTION_TAKEN', 'NO_ACTION', 'WITHDRAWN', 'CLOSED'])
  status!: string;

  @IsOptional()
  @IsString()
  @IsIn(['NONE', 'TEMPORARY_RESTRICTION', 'CONTENT_REMOVED', 'CONTENT_RESTORED', 'REQUEST_MORE_INFORMATION', 'REFERRED_FOR_LEGAL_REVIEW'])
  actionTaken?: string;

  @IsString() @MinLength(1) @MaxLength(2000)
  reviewNote!: string;
}
