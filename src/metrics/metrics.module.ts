import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserEntity } from '../auth/entities/user.entity';
import { TemplateCopyEventEntity } from '../templates/entities/template-copy-event.entity';
import { TemplateEntity } from '../templates/entities/template.entity';
import { MetricsController } from './metrics.controller';
import { MetricsService } from './metrics.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      UserEntity,
      TemplateEntity,
      TemplateCopyEventEntity,
    ]),
  ],
  controllers: [MetricsController],
  providers: [MetricsService],
})
export class MetricsModule {}
