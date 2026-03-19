import { IsOptional, IsString, MaxLength } from 'class-validator';

export class TelegramBotConfirmDto {
  @IsString()
  @MaxLength(64)
  challengeId!: string;

  @IsString()
  @MaxLength(32)
  telegramId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  username?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  firstname?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  lastname?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1024)
  avatarUrl?: string;
}
