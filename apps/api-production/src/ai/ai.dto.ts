import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class AiAssistDto {
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  task!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(6000)
  text!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  targetLanguage?: string;

  @IsBoolean()
  aiProcessingConsent!: boolean;
}
