import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, In, Repository } from 'typeorm';
import { CategoryEntity } from '../entities/category.entity';
import { LikeEntity } from '../entities/like.entity';
import { TemplateEntity } from '../entities/template.entity';
import { QueryTemplatesDto } from '../dto/query-templates.dto';
import { TemplateStatus } from '../entities/template-status.enum';
import { mapTemplateResponse } from '../lib/template-response.mapper';

@Injectable()
export class TemplatesQueryService {
  constructor(
    @InjectRepository(TemplateEntity)
    private readonly templatesRepository: Repository<TemplateEntity>,
    @InjectRepository(CategoryEntity)
    private readonly categoriesRepository: Repository<CategoryEntity>,
    @InjectRepository(LikeEntity)
    private readonly likesRepository: Repository<LikeEntity>,
  ) {}

  async getCategories() {
    return this.categoriesRepository.find({
      select: ['id', 'nameRu', 'nameEn'],
      order: { nameRu: 'ASC' },
    });
  }

  async listTemplates(query: QueryTemplatesDto, currentUserId?: string) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 12;
    const hasSearch = Boolean(query.search?.trim());
    const hasCategory = Boolean(query.categoryId);
    const hasTags = Boolean(query.tags && query.tags.length > 0);
    const prioritizeFavorites = Boolean(query.onlyFavorites && currentUserId);

    const qb = this.templatesRepository
      .createQueryBuilder('template')
      .leftJoinAndSelect('template.author', 'author')
      .leftJoinAndSelect('template.category', 'category')
      .where('template.status = :status', { status: TemplateStatus.PUBLISHED });

    if (prioritizeFavorites) {
      qb.leftJoin(
        'likes',
        'liked_by_user',
        'liked_by_user.templateId = template.id AND liked_by_user.userId = :currentUserId',
        { currentUserId },
      );
    }

    if (hasSearch) qb.setParameter('search', `%${query.search?.trim()}%`);
    if (hasCategory) qb.setParameter('categoryId', query.categoryId);
    if (hasTags) qb.setParameter('tags', query.tags);

    const relevanceParts: string[] = ['0'];
    if (hasSearch) {
      relevanceParts.push(
        `CASE
          WHEN template.name ILIKE :search THEN 40
          WHEN template.description ILIKE :search THEN 20
          ELSE 0
        END`,
      );
    }
    if (hasCategory) relevanceParts.push(`CASE WHEN template.categoryId = :categoryId THEN 25 ELSE 0 END`);
    if (hasTags) relevanceParts.push(`CASE WHEN template.tags && ARRAY[:...tags]::text[] THEN 20 ELSE 0 END`);
    if (prioritizeFavorites) relevanceParts.push(`CASE WHEN liked_by_user.id IS NOT NULL THEN 30 ELSE 0 END`);

    qb.addSelect(`(${relevanceParts.join(' + ')})`, 'relevance_score');
    const hasAnyFilter = hasSearch || hasCategory || hasTags || Boolean(query.onlyFavorites);
    if (hasAnyFilter) qb.orderBy('relevance_score', 'DESC');

    if (query.sort === 'oldest') {
      qb.addOrderBy('template.createdAt', 'ASC');
    } else if (query.sort === 'likes') {
      qb.addOrderBy('template.likesCount', 'DESC').addOrderBy('template.createdAt', 'DESC');
    } else {
      qb.addOrderBy('template.createdAt', 'DESC');
    }

    qb.skip((page - 1) * limit).take(limit);

    const [items, total] = await qb.getManyAndCount();
    const likedIds = await this.getLikedTemplateIds(
      currentUserId,
      items.map((item) => item.id),
    );

    return {
      items: items.map((item) => mapTemplateResponse(item, likedIds.has(item.id))),
      total,
      page,
      limit,
    };
  }

  async getTemplateById(templateId: string, currentUserId?: string) {
    const template = await this.templatesRepository.findOne({
      where: { id: templateId },
      relations: { author: true, category: true },
    });
    if (!template || template.status !== TemplateStatus.PUBLISHED) {
      throw new NotFoundException('Template not found');
    }

    const isLiked = await this.isTemplateLiked(template.id, currentUserId);
    return mapTemplateResponse(template, isLiked);
  }

  async getMyTemplates(userId: string, query: QueryTemplatesDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 12;

    const qb = this.templatesRepository
      .createQueryBuilder('template')
      .leftJoinAndSelect('template.author', 'author')
      .leftJoinAndSelect('template.category', 'category')
      .where('template.userId = :userId', { userId })
      .andWhere('template.status IN (:...statuses)', {
        statuses: [TemplateStatus.PUBLISHED, TemplateStatus.ARCHIVED],
      });

    if (query.search?.trim()) {
      qb.andWhere('(template.name ILIKE :search OR template.description ILIKE :search)', {
        search: `%${query.search.trim()}%`,
      });
    }

    qb.orderBy('template.createdAt', 'DESC').skip((page - 1) * limit).take(limit);

    const [items, total] = await qb.getManyAndCount();
    const likedIds = await this.getLikedTemplateIds(
      userId,
      items.map((item) => item.id),
    );

    return {
      items: items.map((item) => mapTemplateResponse(item, likedIds.has(item.id))),
      total,
      page,
      limit,
    };
  }

  async getMyFavorites(userId: string, query: QueryTemplatesDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 12;

    const qb = this.templatesRepository
      .createQueryBuilder('template')
      .innerJoin('likes', 'like', 'like.templateId = template.id AND like.userId = :userId', {
        userId,
      })
      .leftJoinAndSelect('template.author', 'author')
      .leftJoinAndSelect('template.category', 'category')
      .where(
        new Brackets((whereQb) => {
          whereQb
            .where('template.status = :publishedStatus', {
              publishedStatus: TemplateStatus.PUBLISHED,
            })
            .orWhere('template.status = :archivedStatus AND template.userId = :userId', {
              archivedStatus: TemplateStatus.ARCHIVED,
              userId,
            });
        }),
      )
      .orderBy('like.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    const [items, total] = await qb.getManyAndCount();

    return {
      items: items.map((item) => mapTemplateResponse(item, true)),
      total,
      page,
      limit,
    };
  }

  async getUserTemplateStatusSummary(userId: string) {
    const raw = await this.templatesRepository
      .createQueryBuilder('template')
      .select('template.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .where('template.userId = :userId', { userId })
      .groupBy('template.status')
      .getRawMany<{ status: TemplateStatus; count: string }>();

    const summary = { pending: 0, published: 0, denied: 0, archived: 0 };
    for (const row of raw) {
      const value = Number(row.count ?? 0);
      if (row.status === TemplateStatus.PENDING) summary.pending = value;
      if (row.status === TemplateStatus.PUBLISHED) summary.published = value;
      if (row.status === TemplateStatus.DENIED) summary.denied = value;
      if (row.status === TemplateStatus.ARCHIVED) summary.archived = value;
    }

    return summary;
  }

  async getUserLatestTemplates(userId: string, limit = 5) {
    return this.templatesRepository.find({
      where: { userId },
      relations: { category: true, author: true },
      order: { createdAt: 'DESC' },
      take: Math.max(1, Math.min(20, limit)),
    });
  }

  private async getLikedTemplateIds(userId: string | undefined, templateIds: string[]) {
    if (!userId || templateIds.length === 0) return new Set<string>();

    const likes = await this.likesRepository.find({
      where: { userId, templateId: In(templateIds) },
      select: ['templateId'],
    });

    return new Set(likes.map((like) => like.templateId));
  }

  private async isTemplateLiked(templateId: string, userId?: string) {
    if (!userId) return false;
    return this.likesRepository.exists({
      where: { userId, templateId },
    });
  }
}
