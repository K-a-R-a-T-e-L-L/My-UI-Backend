import { AuthUserResponseDto } from './auth-user.response';

export class AuthTokensResponseDto {
  accessToken!: string;

  user!: AuthUserResponseDto;
}
