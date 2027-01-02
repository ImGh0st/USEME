import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';

export class NotificationListQueryDto {
  @IsOptional()
  @IsBoolean()
  unreadOnly?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  limit?: string;
}
