import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthChallengeEntity } from './entities/auth-challenge.entity';
import { RefreshTokenEntity } from './entities/refresh-token.entity';
import { UserEntity } from './entities/user.entity';
import { JwtAccessGuard } from './guards/jwt-access.guard';
import { AuthTelegramService } from './services/auth-telegram.service';
import { TelegramPollingService } from './telegram-polling.service';
import { TemplatesModule } from '../templates/templates.module';

@Module({
  imports: [
    ConfigModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        secret: configService.get<string>(
          'AUTH_ACCESS_TOKEN_SECRET',
          'dev-access-secret',
        ),
      }),
    }),
    TypeOrmModule.forFeature([
      UserEntity,
      AuthChallengeEntity,
      RefreshTokenEntity,
    ]),
    TemplatesModule,
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    AuthTelegramService,
    JwtAccessGuard,
    TelegramPollingService,
  ],
})
export class AuthModule {}
