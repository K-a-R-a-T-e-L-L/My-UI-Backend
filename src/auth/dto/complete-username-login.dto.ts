import { IsString, Length, MaxLength } from 'class-validator';

export class CompleteUsernameLoginDto {
  @IsString()
  @MaxLength(64)
  challengeId!: string;

  @IsString()
  @Length(6, 6)
  code!: string;
}
