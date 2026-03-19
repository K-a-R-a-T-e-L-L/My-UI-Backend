import { IsString, MaxLength } from 'class-validator';

export class StartUsernameLoginDto {
  @IsString()
  @MaxLength(255)
  username!: string;
}
