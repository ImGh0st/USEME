import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class AttachmentUploadQueryDto {
  @IsOptional() @IsString() @MaxLength(120)
  filename?: string;

  @IsOptional() @IsString() @MaxLength(240)
  caption?: string;

  @IsOptional() @IsIn(['true', 'false'])
  shareWithProviders?: string;
}
