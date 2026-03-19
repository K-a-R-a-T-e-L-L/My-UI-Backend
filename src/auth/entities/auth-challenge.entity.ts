import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

export enum AuthChallengeStatus {
  PENDING = 'pending',
  CONFIRMED = 'confirmed',
  EXPIRED = 'expired',
  CONSUMED = 'consumed',
  REJECTED = 'rejected',
}

export enum AuthChallengeIntent {
  TELEGRAM_REGISTER = 'telegram_register',
  USERNAME_LOGIN = 'username_login',
}

@Entity('auth_challenges')
export class AuthChallengeEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({
    type: 'enum',
    enum: AuthChallengeStatus,
    default: AuthChallengeStatus.PENDING,
  })
  status!: AuthChallengeStatus;

  @Column({ type: 'varchar', length: 32, nullable: true })
  telegramId!: string | null;

  @Column({
    type: 'enum',
    enum: AuthChallengeIntent,
    default: AuthChallengeIntent.TELEGRAM_REGISTER,
  })
  intent!: AuthChallengeIntent;

  @Column({ type: 'varchar', length: 64, nullable: true })
  rejectReason!: string | null;

  @Column({ type: 'varchar', length: 128, nullable: true })
  loginCodeHash!: string | null;

  @Column({ type: 'integer', default: 0 })
  failedAttempts!: number;

  @Column({ type: 'timestamp with time zone' })
  expiresAt!: Date;

  @Column({ type: 'timestamp with time zone', nullable: true })
  confirmedAt!: Date | null;

  @Column({ type: 'timestamp with time zone', nullable: true })
  consumedAt!: Date | null;

  @CreateDateColumn()
  createdAt!: Date;
}
