import { AuthChallengeStatus } from '../entities/auth-challenge.entity';

export class TelegramStatusResponseDto {
  challengeId!: string;

  status!: AuthChallengeStatus;

  rejectReason?: string | null;

  expiresAt!: Date;
}
