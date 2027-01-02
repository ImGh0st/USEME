import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class StartPhoneVerificationDto {
  @IsString()
  @MinLength(8)
  @MaxLength(20)
  phone!: string;
}

export class ConfirmPhoneVerificationDto {
  @IsString()
  @Matches(/^\d{4,10}$/)
  code!: string;
}
