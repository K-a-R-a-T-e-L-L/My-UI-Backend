import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtAccessGuard } from '../auth/guards/jwt-access.guard';
import { CategoryEntity } from './entities/category.entity';
import { LikeEntity } from './entities/like.entity';
import { TemplateCopyEventEntity } from './entities/template-copy-event.entity';
import { TemplateEntity } from './entities/template.entity';
import { TemplatesCommandService } from './services/templates-command.service';
import { TemplatesModerationService } from './services/templates-moderation.service';
import { TemplatesQueryService } from './services/templates-query.service';
import { TemplatesController } from './templates.controller';
import { TemplatesService } from './templates.service';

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
      TemplateEntity,
      CategoryEntity,
      LikeEntity,
      TemplateCopyEventEntity,
    ]),
  ],
  controllers: [TemplatesController],
  providers: [
    TemplatesService,
    TemplatesQueryService,
    TemplatesCommandService,
    TemplatesModerationService,
    JwtAccessGuard,
  ],
  exports: [TypeOrmModule, TemplatesService],
})
export class TemplatesModule {}
