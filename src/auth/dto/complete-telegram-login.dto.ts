import { IsString, MaxLength } from 'class-validator';

export class CompleteTelegramLoginDto {
  @IsString()
  @MaxLength(64)
  challengeId!: string;
}
