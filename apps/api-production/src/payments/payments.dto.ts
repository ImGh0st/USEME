import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class CreateRazorpayOrderDto {
  @IsString()
  @MinLength(8)
  @MaxLength(160)
  @Matches(/^[A-Za-z0-9._:-]{8,160}$/)
  idempotencyKey!: string;
}

export class VerifyRazorpayCheckoutDto {
  @IsString()
  @MinLength(8)
  @MaxLength(100)
  @Matches(/^pay_[A-Za-z0-9]+$/)
  paymentId!: string;

  @IsString()
  @Matches(/^[a-f0-9]{64}$/i)
  signature!: string;
}
