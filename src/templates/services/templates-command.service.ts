import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHmac } from 'node:crypto';
import { Repository } from 'typeorm';
import { CreateTemplateDto } from '../dto/create-template.dto';
import { UpdateTemplateDto } from '../dto/update-template.dto';
import { CategoryEntity } from '../entities/category.entity';
import { LikeEntity } from '../entities/like.entity';
import { TemplateCopyEventEntity } from '../entities/template-copy-event.entity';
import { TemplateEntity } from '../entities/template.entity';
import { TemplateStatus } from '../entities/template-status.enum';
import { mapTemplateResponse } from '../lib/template-response.mapper';
import { TemplatesModerationService } from './templates-moderation.service';

@Injectable()
export class TemplatesCommandService {
  private readonly copyCooldownUntil = new Map<string, number>();
  private readonly defaultCategories = [
    { nameRu: 'Макеты и интерфейсы', nameEn: 'Layouts and interfaces' },
    { nameRu: 'Утилиты и хуки', nameEn: 'Utilities and hooks' },
    { nameRu: 'Стили и анимации', nameEn: 'Styles and animations' },
    { nameRu: 'Медиа и иконки', nameEn: 'Media and icons' },
  ];

  constructor(
    @InjectRepository(TemplateEntity)
    private readonly templatesRepository: Repository<TemplateEntity>,
    @InjectRepository(TemplateCopyEventEntity)
    private readonly copyEventsRepository: Repository<TemplateCopyEventEntity>,
    @InjectRepository(CategoryEntity)
    private readonly categoriesRepository: Repository<CategoryEntity>,
    @InjectRepository(LikeEntity)
    private readonly likesRepository: Repository<LikeEntity>,
    private readonly configService: ConfigService,
    private readonly templatesModerationService: TemplatesModerationService,
  ) {}

  async seedDefaultCategories() {
    for (const category of this.defaultCategories) {
      const existing = await this.categoriesRepository.findOne({
        where: { nameEn: category.nameEn },
        select: ['id'],
      });
      if (!existing) {
        const entity = this.categoriesRepository.create(category);
        await this.categoriesRepository.save(entity);
      }
    }
  }

  async createTemplate(userId: string, dto: CreateTemplateDto) {
    await this.ensurePendingTemplatesLimit(userId);

    const category = await this.categoriesRepository.findOne({
      where: { id: dto.categoryId },
    });
    if (!category) throw new NotFoundException('Category not found');

    const template = this.templatesRepository.create({
      name: dto.name.trim(),
      description: dto.description.trim(),
      tags: dto.tags.map((tag) => tag.trim()).filter(Boolean),
      preview: dto.preview?.trim() || null,
      code: dto.code,
      categoryId: category.id,
      userId,
      status: TemplateStatus.PENDING,
      message: null,
    });

    const saved = await this.templatesRepository.save(template);
    const withRelations = await this.templatesRepository.findOne({
      where: { id: saved.id },
      relations: { author: true, category: true },
    });
    if (!withRelations) throw new NotFoundException('Template not found');

    await this.templatesModerationService.notifyTemplateForModeration(withRelations);
    await this.templatesModerationService.notifyUserAboutPendingStatus(withRelations);

    return mapTemplateResponse(withRelations, false);
  }

  uploadPreview(filename: string) {
    return { url: `/uploads/templates/previews/${filename}` };
  }

  async updateTemplate(userId: string, templateId: string, dto: UpdateTemplateDto) {
    const template = await this.templatesRepository.findOne({
      where: { id: templateId },
      relations: { author: true, category: true },
    });
    if (!template) throw new NotFoundException('Template not found');
    if (template.userId !== userId) throw new ForbiddenException('You are not owner of template');

    if (dto.categoryId) {
      const category = await this.categoriesRepository.findOne({
        where: { id: dto.categoryId },
      });
      if (!category) throw new NotFoundException('Category not found');
      template.categoryId = category.id;
    }

    if (dto.name !== undefined) template.name = dto.name.trim();
    if (dto.description !== undefined) template.description = dto.description.trim();
    if (dto.tags !== undefined) template.tags = dto.tags.map((tag) => tag.trim()).filter(Boolean);
    if (dto.preview !== undefined) template.preview = dto.preview?.trim() || null;
    if (dto.code !== undefined) template.code = dto.code;

    if (template.status === TemplateStatus.DENIED) {
      await this.ensurePendingTemplatesLimit(userId, template.id);
      template.status = TemplateStatus.PENDING;
      template.message = null;
      await this.templatesModerationService.notifyTemplateForModeration(template);
      await this.templatesModerationService.notifyUserAboutPendingStatus(template);
    }

    const saved = await this.templatesRepository.save(template);
    return mapTemplateResponse(saved, false);
  }

  async deleteTemplate(userId: string, templateId: string) {
    const template = await this.templatesRepository.findOne({
      where: { id: templateId },
      select: ['id', 'userId'],
    });
    if (!template) throw new NotFoundException('Template not found');
    if (template.userId !== userId) throw new ForbiddenException('You are not owner of template');

    await this.templatesRepository.delete({ id: templateId });
    return { ok: true };
  }

  async requestPublish(userId: string, templateId: string) {
    const template = await this.templatesRepository.findOne({
      where: { id: templateId },
      relations: { author: true, category: true },
    });
    if (!template) throw new NotFoundException('Template not found');
    if (template.userId !== userId) throw new ForbiddenException('You are not owner of template');

    if (template.status === TemplateStatus.ARCHIVED) {
      template.status = TemplateStatus.PUBLISHED;
      template.message = null;
      const saved = await this.templatesRepository.save(template);
      return mapTemplateResponse(saved, false);
    }

    await this.ensurePendingTemplatesLimit(userId, template.id);
    template.status = TemplateStatus.PENDING;
    template.message = null;
    const saved = await this.templatesRepository.save(template);
    await this.templatesModerationService.notifyTemplateForModeration(saved);
    await this.templatesModerationService.notifyUserAboutPendingStatus(saved);

    return mapTemplateResponse(saved, false);
  }

  async archiveTemplate(userId: string, templateId: string) {
    const template = await this.templatesRepository.findOne({
      where: { id: templateId },
      relations: { author: true, category: true },
    });
    if (!template) throw new NotFoundException('Template not found');
    if (template.userId !== userId) throw new ForbiddenException('You are not owner of template');

    template.status = TemplateStatus.ARCHIVED;
    const saved = await this.templatesRepository.save(template);
    return mapTemplateResponse(saved, false);
  }

  async likeTemplate(userId: string, templateId: string) {
    const template = await this.templatesRepository.findOne({
      where: { id: templateId },
      select: ['id', 'status', 'likesCount', 'userId'],
    });
    if (!template) throw new NotFoundException('Template not found');

    const isOwner = template.userId === userId;
    const canLike =
      template.status === TemplateStatus.PUBLISHED ||
      (template.status === TemplateStatus.ARCHIVED && isOwner);
    if (!canLike) throw new ForbiddenException('Template cannot be liked');

    const existingLike = await this.likesRepository.findOne({
      where: { userId, templateId },
      select: ['id'],
    });
    if (!existingLike) {
      const like = this.likesRepository.create({ userId, templateId });
      await this.likesRepository.save(like);
      await this.templatesRepository.update(templateId, { likesCount: template.likesCount + 1 });
    }
    return { ok: true };
  }

  async unlikeTemplate(userId: string, templateId: string) {
    const template = await this.templatesRepository.findOne({
      where: { id: templateId },
      select: ['id', 'likesCount'],
    });
    if (!template) throw new NotFoundException('Template not found');

    const existingLike = await this.likesRepository.findOne({
      where: { userId, templateId },
      select: ['id'],
    });
    if (existingLike) {
      await this.likesRepository.delete(existingLike.id);
      await this.templatesRepository.update(templateId, {
        likesCount: Math.max(0, template.likesCount - 1),
      });
    }

    return { ok: true };
  }

  async registerCopyEvent(params: { templateId: string; userAgent?: string; ip?: string }) {
    this.enforceCopyCooldown(params.templateId, params.ip);

    const template = await this.templatesRepository.findOne({
      where: { id: params.templateId },
      select: ['id', 'copiesCount'],
    });
    if (!template) throw new NotFoundException('Template not found');

    const event = this.copyEventsRepository.create({
      templateId: template.id,
      userId: null,
      ipHash: this.hashIp(params.ip),
      userAgent: params.userAgent?.slice(0, 512) ?? null,
    });

    await this.copyEventsRepository.save(event);
    await this.templatesRepository.update(template.id, {
      copiesCount: template.copiesCount + 1,
    });

    return { ok: true };
  }

  private async ensurePendingTemplatesLimit(userId: string, excludeTemplateId?: string) {
    const pendingLimit = this.configService.get<number>('TEMPLATES_PENDING_LIMIT', 3);
    const qb = this.templatesRepository
      .createQueryBuilder('template')
      .where('template.userId = :userId', { userId })
      .andWhere('template.status = :status', { status: TemplateStatus.PENDING });

    if (excludeTemplateId) {
      qb.andWhere('template.id != :excludeTemplateId', { excludeTemplateId });
    }

    const pendingCount = await qb.getCount();
    if (pendingCount >= pendingLimit) {
      throw new HttpException(
        `У вас уже ${pendingCount} шаблон(а/ов) на модерации. Дождитесь решения модератора.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private enforceCopyCooldown(templateId: string, ip?: string) {
    const cooldownSec = this.configService.get<number>('TEMPLATES_COPY_COOLDOWN_SEC', 5);
    if (cooldownSec <= 0) return;

    const actor = ip?.trim() || 'anonymous';
    const key = `${templateId}:${actor}`;
    const now = Date.now();
    const cooldownUntil = this.copyCooldownUntil.get(key) ?? 0;
    if (cooldownUntil > now) {
      throw new HttpException(
        `Слишком часто. Повторите через ${Math.max(1, Math.ceil((cooldownUntil - now) / 1000))} сек.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    this.copyCooldownUntil.set(key, now + cooldownSec * 1000);
  }

  private hashIp(ip?: string) {
    if (!ip) return null;
    const secret = this.configService.get<string>('AUTH_REFRESH_TOKEN_HASH_SECRET', 'dev-ip-hash-secret');
    return createHmac('sha256', secret).update(ip).digest('hex');
  }
}
