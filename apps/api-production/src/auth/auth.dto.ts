import { IsBoolean, IsEmail, IsIn, IsOptional, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';

export class RegisterDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  displayName!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(128)
  password!: string;

  @IsOptional()
  @IsString()
  @Matches(/^\+[1-9]\d{7,14}$/)
  phoneE164?: string;

  @IsOptional()
  @IsIn(['customer', 'worker', 'business'])
  role?: 'customer' | 'worker' | 'business';

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  businessName?: string;

  @IsOptional()
  @IsBoolean()
  termsAccepted?: boolean;

  @IsOptional()
  @IsBoolean()
  privacyAccepted?: boolean;

  @IsOptional()
  @IsBoolean()
  communityGuidelinesAccepted?: boolean;
}

export class LoginDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;
}

export class SwitchRoleDto {
  @IsIn(['customer', 'worker', 'business'])
  role!: 'customer' | 'worker' | 'business';
}

export class ChangePasswordDto {
  @IsString()
  @MinLength(10)
  @MaxLength(128)
  currentPassword!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(128)
  newPassword!: string;
}

export class NativeRefreshDto {
  @IsString()
  @MinLength(32)
  @MaxLength(128)
  refreshToken!: string;
}

export class AddRoleDto {
  @IsIn(['worker', 'business'])
  role!: 'worker' | 'business';

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(140)
  businessName?: string;
}
