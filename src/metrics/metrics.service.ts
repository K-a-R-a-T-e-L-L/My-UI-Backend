import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserEntity } from '../auth/entities/user.entity';
import { TemplateCopyEventEntity } from '../templates/entities/template-copy-event.entity';
import { TemplateEntity } from '../templates/entities/template.entity';
import { TemplateStatus } from '../templates/entities/template-status.enum';

@Injectable()
export class MetricsService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly usersRepository: Repository<UserEntity>,
    @InjectRepository(TemplateEntity)
    private readonly templatesRepository: Repository<TemplateEntity>,
    @InjectRepository(TemplateCopyEventEntity)
    private readonly copyEventsRepository: Repository<TemplateCopyEventEntity>,
  ) {}

  async getOverview() {
    const registeredUsers = await this.usersRepository.count();
    const publishedTemplates = await this.templatesRepository.count({
      where: { status: TemplateStatus.PUBLISHED },
    });
    const totalTemplates = publishedTemplates;

    const activeAuthorsRaw = await this.templatesRepository
      .createQueryBuilder('template')
      .select('COUNT(DISTINCT template.userId)', 'count')
      .where('template.status = :status', {
        status: TemplateStatus.PUBLISHED,
      })
      .getRawOne<{ count: string }>();

    const startOfUtcDay = new Date();
    startOfUtcDay.setUTCHours(0, 0, 0, 0);

    const copiesToday = await this.copyEventsRepository
      .createQueryBuilder('event')
      .innerJoin('event.template', 'template')
      .where('event.createdAt >= :start', { start: startOfUtcDay })
      .andWhere('template.status = :status', {
        status: TemplateStatus.PUBLISHED,
      })
      .getCount();

    return {
      registeredUsers,
      activeAuthors: Number(activeAuthorsRaw?.count ?? 0),
      totalTemplates,
      publishedTemplates,
      copiesToday,
    };
  }

  async getDailyCopies(days: number) {
    const safeDays = Math.max(1, Math.min(days, 365));

    const start = new Date();
    start.setUTCHours(0, 0, 0, 0);
    start.setUTCDate(start.getUTCDate() - (safeDays - 1));

    const rows = await this.copyEventsRepository
      .createQueryBuilder('event')
      .innerJoin('event.template', 'template')
      .select(`TO_CHAR(DATE(event."createdAt"), 'YYYY-MM-DD')`, 'date')
      .addSelect('COUNT(*)', 'count')
      .where('event.createdAt >= :start', { start })
      .andWhere('template.status = :status', {
        status: TemplateStatus.PUBLISHED,
      })
      .groupBy('DATE(event.createdAt)')
      .orderBy('DATE(event.createdAt)', 'ASC')
      .getRawMany<{ date: string; count: string }>();

    const map = new Map(rows.map((row) => [row.date, Number(row.count)]));
    const items: Array<{ date: string; count: number }> = [];

    for (let i = 0; i < safeDays; i += 1) {
      const day = new Date(start);
      day.setUTCDate(start.getUTCDate() + i);
      const date = day.toISOString().slice(0, 10);
      items.push({
        date,
        count: map.get(date) ?? 0,
      });
    }

    return { items };
  }
}
