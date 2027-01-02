import { IsOptional, IsString, MaxLength, MinLength, Matches } from 'class-validator';

export class SendConversationMessageDto {
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  body!: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9._:-]{8,160}$/)
  dedupeKey?: string;
}

export class ConversationListQueryDto {
  @IsOptional()
  @IsString()
  @Matches(/^\d{1,3}$/)
  limit?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  before?: string;
}
