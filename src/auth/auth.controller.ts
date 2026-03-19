import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { extname, join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { AuthService } from './auth.service';
import { CompleteTelegramLoginDto } from './dto/complete-telegram-login.dto';
import { TelegramBotConfirmDto } from './dto/telegram-bot-confirm.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { JwtAccessGuard } from './guards/jwt-access.guard';
import type { JwtAccessPayload } from './auth.types';
import { StartUsernameLoginDto } from './dto/start-username-login.dto';
import { CompleteUsernameLoginDto } from './dto/complete-username-login.dto';
import { RateLimit } from '../common/rate-limit/rate-limit.decorator';
import { isAllowedImageSignature } from '../common/upload/image-signature.util';

type AuthenticatedRequest = Request & { user: JwtAccessPayload };
type UploadedImageFile = { filename: string; mimetype: string; path: string };

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('telegram/start')
  @RateLimit({ name: 'auth_telegram_start', limit: 5, windowSec: 60, scope: 'ip' })
  startTelegramLogin(@Req() req: Request) {
    return this.authService.startTelegramLogin(req.ip);
  }

  @Post('username/start')
  @RateLimit({ name: 'auth_username_start', limit: 3, windowSec: 60, scope: 'ip' })
  startUsernameLogin(@Body() dto: StartUsernameLoginDto, @Req() req: Request) {
    return this.authService.startUsernameLogin(dto, req.ip);
  }

  @Post('username/complete')
  @RateLimit({ name: 'auth_username_complete', limit: 10, windowSec: 60, scope: 'ip' })
  async completeUsernameLogin(
    @Body() dto: CompleteUsernameLoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.completeUsernameLogin(dto, req.ip);
    this.setAccessCookie(res, result.accessToken);
    this.setRefreshCookie(res, result.refreshToken);

    return {
      accessToken: result.accessToken,
      user: result.user,
    };
  }

  @Post('telegram/bot-confirm')
  @RateLimit({ name: 'auth_telegram_bot_confirm', limit: 60, windowSec: 60, scope: 'ip' })
  confirmTelegramLoginFromBot(
    @Body() dto: TelegramBotConfirmDto,
    @Headers('x-bot-secret') botSecret?: string,
  ) {
    return this.authService.confirmTelegramLoginFromBot(dto, botSecret);
  }

  @Post('telegram/webhook')
  @RateLimit({ name: 'auth_telegram_webhook', limit: 60, windowSec: 60, scope: 'ip' })
  @HttpCode(HttpStatus.OK)
  handleTelegramWebhook(
    @Body() update: unknown,
    @Headers('x-telegram-bot-api-secret-token') telegramSecret?: string,
  ) {
    return this.authService.handleTelegramWebhook(update, telegramSecret);
  }

  @Get('telegram/status/:challengeId')
  getTelegramStatus(@Param('challengeId') challengeId: string) {
    return this.authService.getTelegramLoginStatus(challengeId);
  }

  @Post('telegram/complete')
  @RateLimit({ name: 'auth_telegram_complete', limit: 10, windowSec: 60, scope: 'ip' })
  async completeTelegramLogin(
    @Body() dto: CompleteTelegramLoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.completeTelegramLogin(dto, req.ip);
    this.setAccessCookie(res, result.accessToken);
    this.setRefreshCookie(res, result.refreshToken);

    return {
      accessToken: result.accessToken,
      user: result.user,
    };
  }

  @Post('refresh')
  @RateLimit({ name: 'auth_refresh', limit: 30, windowSec: 60, scope: 'ip' })
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const refreshToken = req.cookies?.refresh_token as string | undefined;
    const result = await this.authService.refreshByToken(refreshToken);
    this.setAccessCookie(res, result.accessToken);
    this.setRefreshCookie(res, result.refreshToken);

    return {
      accessToken: result.accessToken,
      user: result.user,
    };
  }

  @Post('logout')
  @RateLimit({ name: 'auth_logout', limit: 30, windowSec: 60, scope: 'ip' })
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const refreshToken = req.cookies?.refresh_token as string | undefined;
    await this.authService.logout(refreshToken);

    res.clearCookie('refresh_token', { path: '/api/auth' });
    res.clearCookie('access_token', { path: '/' });

    return { ok: true };
  }

  @Get('me')
  @UseGuards(JwtAccessGuard)
  me(@Req() req: AuthenticatedRequest) {
    return this.authService.getCurrentUser(req.user);
  }

  @Patch('me')
  @UseGuards(JwtAccessGuard)
  @RateLimit({ name: 'auth_me_patch', limit: 20, windowSec: 3600, scope: 'user' })
  updateMe(@Req() req: AuthenticatedRequest, @Body() dto: UpdateProfileDto) {
    return this.authService.updateCurrentUser(req.user, dto);
  }

  @Post('me/avatar')
  @UseGuards(JwtAccessGuard)
  @RateLimit({ name: 'auth_me_avatar', limit: 10, windowSec: 3600, scope: 'user' })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: (_req, _file, cb) => {
          const destination = join(process.cwd(), 'uploads', 'avatars');
          mkdirSync(destination, { recursive: true });
          cb(null, destination);
        },
        filename: (_req, file, cb) => {
          const extension = extname(file.originalname).toLowerCase();
          const safeExtension = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(extension)
            ? extension
            : '.jpg';
          cb(null, `${Date.now()}-${randomBytes(8).toString('hex')}${safeExtension}`);
        },
      }),
      limits: {
        fileSize: 5 * 1024 * 1024,
      },
    }),
  )
  async uploadMeAvatar(
    @Req() req: AuthenticatedRequest,
    @UploadedFile() file?: UploadedImageFile,
  ) {
    if (!file) {
      throw new BadRequestException('Avatar file is required');
    }

    if (!file.mimetype.startsWith('image/')) {
      throw new BadRequestException('Only image files are allowed');
    }

    const isAllowed = await isAllowedImageSignature(file.path);
    if (!isAllowed) {
      await unlink(file.path).catch(() => undefined);
      throw new BadRequestException('Unsupported or invalid image file');
    }

    const avatarPath = `/uploads/avatars/${file.filename}`;
    return this.authService.updateCurrentUserAvatar(req.user, avatarPath);
  }

  private setAccessCookie(res: Response, accessToken: string) {
    const isProd = process.env.NODE_ENV === 'production';

    res.cookie('access_token', accessToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/',
      maxAge: 4 * 60 * 1000,
    });
  }

  private setRefreshCookie(res: Response, refreshToken: string) {
    const isProd = process.env.NODE_ENV === 'production';
    const refreshMaxAgeMs = 7 * 24 * 60 * 60 * 1000;

    res.cookie('refresh_token', refreshToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/api/auth',
      maxAge: refreshMaxAgeMs,
    });
  }
}
