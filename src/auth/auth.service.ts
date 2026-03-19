import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { createHmac, randomBytes, randomInt } from 'node:crypto';
import { Repository } from 'typeorm';
import {
  AuthChallengeEntity,
  AuthChallengeIntent,
  AuthChallengeStatus,
} from './entities/auth-challenge.entity';
import { RefreshTokenEntity } from './entities/refresh-token.entity';
import { UserEntity } from './entities/user.entity';
import { CompleteTelegramLoginDto } from './dto/complete-telegram-login.dto';
import { TelegramBotConfirmDto } from './dto/telegram-bot-confirm.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { AuthUserResponse, JwtAccessPayload } from './auth.types';
import { StartUsernameLoginDto } from './dto/start-username-login.dto';
import { CompleteUsernameLoginDto } from './dto/complete-username-login.dto';
import { AuthTelegramService } from './services/auth-telegram.service';

type TelegramWebhookUpdate = {
  message?: {
    text?: string;
    from?: {
      id: number;
      username?: string;
      first_name?: string;
      last_name?: string;
    };
  };
};

@Injectable()
export class AuthService {
  private readonly ipActionCooldownUntil = new Map<string, number>();
  constructor(
    @InjectRepository(UserEntity)
    private readonly usersRepository: Repository<UserEntity>,
    @InjectRepository(AuthChallengeEntity)
    private readonly challengeRepository: Repository<AuthChallengeEntity>,
    @InjectRepository(RefreshTokenEntity)
    private readonly refreshTokenRepository: Repository<RefreshTokenEntity>,
    private readonly configService: ConfigService,
    private readonly jwtService: JwtService,
    private readonly authTelegramService: AuthTelegramService,
  ) {}

  async startTelegramLogin(ip?: string) {
    this.enforceIpCooldown('telegram_start', ip, 30);
    const ttlMinutes = this.configService.get<number>(
      'AUTH_TELEGRAM_CHALLENGE_TTL_MIN',
      5,
    );

    const challenge = this.challengeRepository.create({
      status: AuthChallengeStatus.PENDING,
      intent: AuthChallengeIntent.TELEGRAM_REGISTER,
      rejectReason: null,
      expiresAt: new Date(Date.now() + ttlMinutes * 60_000),
      loginCodeHash: null,
    });
    await this.challengeRepository.save(challenge);

    const botUsername = this.configService.getOrThrow<string>(
      'AUTH_TELEGRAM_BOT_USERNAME',
    );

    return {
      challengeId: challenge.id,
      botUrl: `https://t.me/${botUsername}?start=login_${challenge.id}`,
      expiresAt: challenge.expiresAt,
    };
  }

  async startUsernameLogin(dto: StartUsernameLoginDto, ip?: string) {
    this.enforceIpCooldown('username_start', ip, 15);
    const username = dto.username.trim().replace(/^@+/, '');
    if (!username) {
      throw new NotFoundException('User not found');
    }

    const user = await this.usersRepository
      .createQueryBuilder('user')
      .where('LOWER(user.username) = LOWER(:username)', { username })
      .getOne();

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const resendCooldownSec = this.configService.get<number>(
      'AUTH_USERNAME_CODE_RESEND_COOLDOWN_SEC',
      60,
    );

    const latestCodeChallenge = await this.challengeRepository
      .createQueryBuilder('challenge')
      .where('challenge.telegramId = :telegramId', {
        telegramId: user.telegramId,
      })
      .andWhere('challenge.loginCodeHash IS NOT NULL')
      .orderBy('challenge.createdAt', 'DESC')
      .getOne();

    if (latestCodeChallenge) {
      const ageMs = Date.now() - latestCodeChallenge.createdAt.getTime();
      const cooldownMs = resendCooldownSec * 1000;
      if (ageMs < cooldownMs) {
        const retryAfterSec = Math.max(
          1,
          Math.ceil((cooldownMs - ageMs) / 1000),
        );
        throw new HttpException(
          `РљРѕРґ СѓР¶Рµ РѕС‚РїСЂР°РІР»РµРЅ. РџРѕРІС‚РѕСЂРёС‚Рµ С‡РµСЂРµР· ${retryAfterSec} СЃРµРє.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    const ttlMinutes = this.configService.get<number>(
      'AUTH_TELEGRAM_CHALLENGE_TTL_MIN',
      5,
    );

    const code = this.generateLoginCode();

    const challenge = this.challengeRepository.create({
      status: AuthChallengeStatus.PENDING,
      intent: AuthChallengeIntent.USERNAME_LOGIN,
      rejectReason: null,
      telegramId: user.telegramId,
      loginCodeHash: this.hashLoginCode(code),
      expiresAt: new Date(Date.now() + ttlMinutes * 60_000),
      confirmedAt: null,
      consumedAt: null,
    });
    await this.challengeRepository.save(challenge);

    await this.authTelegramService.sendTelegramLoginCode(user.telegramId, code, ttlMinutes);

    return {
      challengeId: challenge.id,
      expiresAt: challenge.expiresAt,
    };
  }

  async completeUsernameLogin(dto: CompleteUsernameLoginDto, ip?: string) {
    this.enforceIpCooldown(
      'username_complete',
      ip,
      this.configService.get<number>('AUTH_USERNAME_COMPLETE_COOLDOWN_SEC', 2),
    );

    const challenge = await this.challengeRepository.findOne({
      where: { id: dto.challengeId },
    });

    if (!challenge) {
      throw new NotFoundException('Challenge not found');
    }

    if (challenge.status !== AuthChallengeStatus.PENDING) {
      throw new ForbiddenException('Challenge is not pending');
    }

    if (!challenge.loginCodeHash || !challenge.telegramId) {
      throw new ForbiddenException('Challenge cannot be completed with code');
    }

    if (challenge.expiresAt.getTime() < Date.now()) {
      challenge.status = AuthChallengeStatus.EXPIRED;
      await this.challengeRepository.save(challenge);
      throw new ForbiddenException('Challenge expired');
    }

    const incomingHash = this.hashLoginCode(dto.code.trim());
    if (incomingHash !== challenge.loginCodeHash) {
      const maxAttempts = this.configService.get<number>(
        'AUTH_LOGIN_CODE_MAX_ATTEMPTS',
        5,
      );
      challenge.failedAttempts = (challenge.failedAttempts ?? 0) + 1;
      if (challenge.failedAttempts >= maxAttempts) {
        challenge.status = AuthChallengeStatus.EXPIRED;
      }
      await this.challengeRepository.save(challenge);
      throw new ForbiddenException('Invalid login code');
    }

    const user = await this.usersRepository.findOne({
      where: { telegramId: challenge.telegramId },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    challenge.status = AuthChallengeStatus.CONSUMED;
    challenge.consumedAt = new Date();
    challenge.loginCodeHash = null;
    challenge.failedAttempts = 0;
    await this.challengeRepository.save(challenge);

    const syncedUser = await this.syncUserFromTelegram(user);
    return this.issueAuthTokens(syncedUser);
  }

  async getUserByTelegramId(telegramId: string) {
    return this.usersRepository.findOne({
      where: { telegramId },
    });
  }

  async confirmTelegramLoginFromBot(
    dto: TelegramBotConfirmDto,
    botSecret?: string,
  ) {
    const expectedSecret = this.configService.getOrThrow<string>(
      'AUTH_TELEGRAM_BOT_CONFIRM_SECRET',
    );

    if (!botSecret || botSecret !== expectedSecret) {
      throw new ForbiddenException('Invalid bot secret');
    }

    const challenge = await this.challengeRepository.findOne({
      where: { id: dto.challengeId },
    });

    if (!challenge) {
      throw new NotFoundException('Challenge not found');
    }

    if (challenge.status !== AuthChallengeStatus.PENDING) {
      throw new ForbiddenException('Challenge is not pending');
    }

    if (challenge.expiresAt.getTime() < Date.now()) {
      challenge.status = AuthChallengeStatus.EXPIRED;
      challenge.rejectReason = null;
      await this.challengeRepository.save(challenge);
      throw new ForbiddenException('Challenge expired');
    }

    if (challenge.intent === AuthChallengeIntent.TELEGRAM_REGISTER) {
      const existingUser = await this.usersRepository.findOne({
        where: { telegramId: dto.telegramId },
      });

      if (existingUser) {
        challenge.telegramId = dto.telegramId;
        challenge.status = AuthChallengeStatus.REJECTED;
        challenge.rejectReason = 'account_exists';
        await this.challengeRepository.save(challenge);
        await this.authTelegramService.sendTelegramAccountExistsMessage(
          dto.telegramId,
        );
        return {
          ok: true,
          replyText: 'Account already exists. Use username login.',
        };
      }
    }

    const user = await this.upsertTelegramUser(dto);

    challenge.telegramId = user.telegramId;
    challenge.status = AuthChallengeStatus.CONFIRMED;
    challenge.rejectReason = null;
    challenge.confirmedAt = new Date();
    await this.challengeRepository.save(challenge);

    await this.authTelegramService.sendTelegramConfirmationMessage(user.telegramId);

    return {
      ok: true,
      replyText: '? Р’С…РѕРґ РїРѕРґС‚РІРµСЂР¶РґС‘РЅ. Р’РѕР·РІСЂР°С‰Р°Р№С‚РµСЃСЊ РЅР° СЃР°Р№С‚.',
    };
  }

  async handleTelegramWebhook(update: unknown, telegramSecret?: string) {
    const expectedSecret = this.configService.getOrThrow<string>(
      'AUTH_TELEGRAM_BOT_CONFIRM_SECRET',
    );

    if (!telegramSecret || telegramSecret !== expectedSecret) {
      throw new ForbiddenException('Invalid telegram webhook secret');
    }

    const payload = update as TelegramWebhookUpdate;
    const text = payload.message?.text?.trim();
    const from = payload.message?.from;

    if (!text || !from || !text.startsWith('/start')) {
      return { ok: true, handled: false };
    }

    const [, startPayload] = text.split(' ', 2);
    if (!startPayload || !startPayload.startsWith('login_')) {
      return { ok: true, handled: false };
    }

    const challengeId = startPayload.replace('login_', '').trim();
    if (!challengeId) {
      return { ok: true, handled: false };
    }

    await this.confirmTelegramLoginFromBot(
      {
        challengeId,
        telegramId: String(from.id),
        username: from.username,
        firstname: from.first_name,
        lastname: from.last_name,
      },
      expectedSecret,
    );

    return { ok: true, handled: true };
  }

  async getTelegramLoginStatus(challengeId: string) {
    const challenge = await this.challengeRepository.findOne({
      where: { id: challengeId },
    });

    if (!challenge) {
      throw new NotFoundException('Challenge not found');
    }

    if (
      challenge.status === AuthChallengeStatus.PENDING &&
      challenge.expiresAt.getTime() < Date.now()
    ) {
      challenge.status = AuthChallengeStatus.EXPIRED;
      await this.challengeRepository.save(challenge);
    }

    return {
      challengeId: challenge.id,
      status: challenge.status,
      rejectReason: challenge.rejectReason,
      expiresAt: challenge.expiresAt,
    };
  }

  async completeTelegramLogin(dto: CompleteTelegramLoginDto, ip?: string) {
    this.enforceIpCooldown(
      'telegram_complete',
      ip,
      this.configService.get<number>('AUTH_TELEGRAM_COMPLETE_COOLDOWN_SEC', 2),
    );

    const challenge = await this.challengeRepository.findOne({
      where: { id: dto.challengeId },
    });

    if (!challenge) {
      throw new NotFoundException('Challenge not found');
    }

    if (challenge.status !== AuthChallengeStatus.CONFIRMED) {
      throw new ForbiddenException('Challenge is not confirmed');
    }

    if (!challenge.telegramId) {
      throw new ForbiddenException('Challenge has no telegram user');
    }

    if (challenge.expiresAt.getTime() < Date.now()) {
      challenge.status = AuthChallengeStatus.EXPIRED;
      await this.challengeRepository.save(challenge);
      throw new ForbiddenException('Challenge expired');
    }

    const user = await this.usersRepository.findOne({
      where: { telegramId: challenge.telegramId },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    challenge.status = AuthChallengeStatus.CONSUMED;
    challenge.consumedAt = new Date();
    challenge.failedAttempts = 0;
    await this.challengeRepository.save(challenge);

    const syncedUser = await this.syncUserFromTelegram(user);
    return this.issueAuthTokens(syncedUser);
  }

  async refreshByToken(rawRefreshToken?: string) {
    if (!rawRefreshToken) {
      throw new UnauthorizedException('Missing refresh token');
    }

    const refreshTokenHash = this.hashRefreshToken(rawRefreshToken);

    const refreshToken = await this.refreshTokenRepository.findOne({
      where: { tokenHash: refreshTokenHash },
      relations: { user: true },
    });

    if (!refreshToken || refreshToken.revokedAt) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    if (refreshToken.expiresAt.getTime() < Date.now()) {
      throw new UnauthorizedException('Refresh token expired');
    }

    refreshToken.revokedAt = new Date();
    await this.refreshTokenRepository.save(refreshToken);

    return this.issueAuthTokens(refreshToken.user, refreshToken.id);
  }

  async logout(rawRefreshToken?: string) {
    if (!rawRefreshToken) {
      return { ok: true };
    }

    const refreshTokenHash = this.hashRefreshToken(rawRefreshToken);

    const refreshToken = await this.refreshTokenRepository.findOne({
      where: { tokenHash: refreshTokenHash },
    });

    if (refreshToken && !refreshToken.revokedAt) {
      refreshToken.revokedAt = new Date();
      await this.refreshTokenRepository.save(refreshToken);
    }

    return { ok: true };
  }

  async getCurrentUser(accessPayload: JwtAccessPayload) {
    const user = await this.usersRepository.findOne({
      where: { id: accessPayload.sub },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return this.toAuthUserResponse(user);
  }

  async updateCurrentUser(
    accessPayload: JwtAccessPayload,
    dto: UpdateProfileDto,
  ) {
    const user = await this.usersRepository.findOne({
      where: { id: accessPayload.sub },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (dto.description !== undefined) {
      user.description = dto.description.trim() || null;
      user.descriptionEditedManually = true;
    }

    if (dto.firstname !== undefined) {
      user.firstname = dto.firstname.trim() || null;
      user.firstnameEditedManually = true;
    }

    if (dto.lastname !== undefined) {
      user.lastname = dto.lastname.trim() || null;
      user.lastnameEditedManually = true;
    }

    const savedUser = await this.usersRepository.save(user);
    return this.toAuthUserResponse(savedUser);
  }

  async updateCurrentUserAvatar(
    accessPayload: JwtAccessPayload,
    avatarUrl: string,
  ) {
    const user = await this.usersRepository.findOne({
      where: { id: accessPayload.sub },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    user.avatarUrl = avatarUrl;
    user.avatarEditedManually = true;

    const savedUser = await this.usersRepository.save(user);
    return this.toAuthUserResponse(savedUser);
  }

  private async upsertTelegramUser(dto: TelegramBotConfirmDto) {
    const telegramProfile = await this.authTelegramService.fetchTelegramProfile(dto.telegramId);

    let user = await this.usersRepository.findOne({
      where: { telegramId: dto.telegramId },
    });

    if (!user) {
      user = this.usersRepository.create({
        telegramId: dto.telegramId,
        username: dto.username ?? telegramProfile.username,
        firstname: dto.firstname ?? telegramProfile.firstname,
        firstnameEditedManually: false,
        lastname: dto.lastname ?? telegramProfile.lastname,
        lastnameEditedManually: false,
        avatarUrl: telegramProfile.avatarUrl,
        avatarEditedManually: false,
        description: telegramProfile.bio,
        descriptionEditedManually: false,
      });
    } else {
      user.username = dto.username ?? telegramProfile.username ?? user.username;
      if (!user.firstnameEditedManually) {
        user.firstname =
          dto.firstname ?? telegramProfile.firstname ?? user.firstname;
      }
      if (!user.lastnameEditedManually) {
        user.lastname =
          dto.lastname ?? telegramProfile.lastname ?? user.lastname;
      }
      if (!user.avatarEditedManually && telegramProfile.avatarUrl) {
        user.avatarUrl = telegramProfile.avatarUrl;
      }

      if (!user.descriptionEditedManually && telegramProfile.bio) {
        user.description = telegramProfile.bio;
      }
    }

    return this.usersRepository.save(user);
  }

  private async syncUserFromTelegram(user: UserEntity) {
    const telegramProfile = await this.authTelegramService.fetchTelegramProfile(user.telegramId);

    user.username = telegramProfile.username ?? user.username;
    if (!user.firstnameEditedManually) {
      user.firstname = telegramProfile.firstname ?? user.firstname;
    }
    if (!user.lastnameEditedManually) {
      user.lastname = telegramProfile.lastname ?? user.lastname;
    }
    if (!user.avatarEditedManually && telegramProfile.avatarUrl) {
      user.avatarUrl = telegramProfile.avatarUrl;
    }

    if (!user.descriptionEditedManually) {
      user.description = telegramProfile.bio;
    }

    return this.usersRepository.save(user);
  }



  private async issueAuthTokens(user: UserEntity, replacedTokenId?: string) {
    const accessToken = await this.signAccessToken(user);

    const refreshTokenRaw = this.generateRefreshTokenValue();
    const refreshTokenHash = this.hashRefreshToken(refreshTokenRaw);

    const refreshTtlDays = this.configService.get<number>(
      'AUTH_REFRESH_TOKEN_TTL_DAYS',
      7,
    );

    const refreshToken = this.refreshTokenRepository.create({
      user,
      tokenHash: refreshTokenHash,
      expiresAt: new Date(Date.now() + refreshTtlDays * 24 * 60 * 60 * 1000),
      revokedAt: null,
      replacedByTokenId: null,
    });

    const savedRefreshToken =
      await this.refreshTokenRepository.save(refreshToken);

    if (replacedTokenId) {
      await this.refreshTokenRepository.update(replacedTokenId, {
        replacedByTokenId: savedRefreshToken.id,
      });
    }

    return {
      accessToken,
      refreshToken: refreshTokenRaw,
      user: this.toAuthUserResponse(user),
    };
  }

  private async signAccessToken(user: UserEntity) {
    const payload: JwtAccessPayload = {
      sub: user.id,
      telegramId: user.telegramId,
    };

    return this.jwtService.signAsync(payload, {
      secret: this.configService.getOrThrow<string>('AUTH_ACCESS_TOKEN_SECRET'),
      expiresIn: this.configService.get<number>(
        'AUTH_ACCESS_TOKEN_TTL_SEC',
        240,
      ),
    });
  }

  private generateRefreshTokenValue() {
    return randomBytes(48).toString('base64url');
  }

  private hashRefreshToken(rawToken: string) {
    const hashSecret = this.configService.getOrThrow<string>(
      'AUTH_REFRESH_TOKEN_HASH_SECRET',
    );
    return createHmac('sha256', hashSecret).update(rawToken).digest('hex');
  }

  private generateLoginCode() {
    const code = randomInt(0, 1_000_000);
    return code.toString().padStart(6, '0');
  }

  private hashLoginCode(code: string) {
    const secret = this.configService.getOrThrow<string>(
      'AUTH_LOGIN_CODE_HASH_SECRET',
    );
    return createHmac('sha256', secret).update(code).digest('hex');
  }

  private enforceIpCooldown(
    scope: string,
    ip: string | undefined,
    cooldownSec: number,
  ) {
    if (!ip) {
      return;
    }

    const key = `${scope}:${ip.trim()}`;
    const now = Date.now();
    const cooldownUntil = this.ipActionCooldownUntil.get(key) ?? 0;

    if (cooldownUntil > now) {
      const retryAfterSec = Math.max(
        1,
        Math.ceil((cooldownUntil - now) / 1000),
      );
      throw new HttpException(
        `РЎР»РёС€РєРѕРј С‡Р°СЃС‚С‹Рµ РїРѕРїС‹С‚РєРё. РџРѕРІС‚РѕСЂРёС‚Рµ С‡РµСЂРµР· ${retryAfterSec} СЃРµРє.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    this.ipActionCooldownUntil.set(key, now + cooldownSec * 1000);
  }
  private toAuthUserResponse(user: UserEntity): AuthUserResponse {
    return {
      id: user.id,
      username: user.username,
      firstname: user.firstname,
      lastname: user.lastname,
      description: user.description,
      avatarUrl: user.avatarUrl,
      createdAt: user.createdAt,
    };
  }


}

