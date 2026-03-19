import { Injectable, OnModuleInit } from '@nestjs/common';
import { CreateTemplateDto } from './dto/create-template.dto';
import { QueryTemplatesDto } from './dto/query-templates.dto';
import { UpdateTemplateDto } from './dto/update-template.dto';
import { TemplatesCommandService } from './services/templates-command.service';
import { TemplatesModerationService } from './services/templates-moderation.service';
import { TemplatesQueryService } from './services/templates-query.service';

@Injectable()
export class TemplatesService implements OnModuleInit {
  constructor(
    private readonly templatesQueryService: TemplatesQueryService,
    private readonly templatesCommandService: TemplatesCommandService,
    private readonly templatesModerationService: TemplatesModerationService,
  ) {}

  async onModuleInit() {
    await this.templatesCommandService.seedDefaultCategories();
  }

  getCategories() {
    return this.templatesQueryService.getCategories();
  }

  listTemplates(query: QueryTemplatesDto, currentUserId?: string) {
    return this.templatesQueryService.listTemplates(query, currentUserId);
  }

  getTemplateById(templateId: string, currentUserId?: string) {
    return this.templatesQueryService.getTemplateById(templateId, currentUserId);
  }

  getMyTemplates(userId: string, query: QueryTemplatesDto) {
    return this.templatesQueryService.getMyTemplates(userId, query);
  }

  getMyFavorites(userId: string, query: QueryTemplatesDto) {
    return this.templatesQueryService.getMyFavorites(userId, query);
  }

  getUserTemplateStatusSummary(userId: string) {
    return this.templatesQueryService.getUserTemplateStatusSummary(userId);
  }

  getUserLatestTemplates(userId: string, limit = 5) {
    return this.templatesQueryService.getUserLatestTemplates(userId, limit);
  }

  createTemplate(userId: string, dto: CreateTemplateDto) {
    return this.templatesCommandService.createTemplate(userId, dto);
  }

  uploadPreview(filename: string) {
    return this.templatesCommandService.uploadPreview(filename);
  }

  updateTemplate(userId: string, templateId: string, dto: UpdateTemplateDto) {
    return this.templatesCommandService.updateTemplate(userId, templateId, dto);
  }

  deleteTemplate(userId: string, templateId: string) {
    return this.templatesCommandService.deleteTemplate(userId, templateId);
  }

  requestPublish(userId: string, templateId: string) {
    return this.templatesCommandService.requestPublish(userId, templateId);
  }

  archiveTemplate(userId: string, templateId: string) {
    return this.templatesCommandService.archiveTemplate(userId, templateId);
  }

  likeTemplate(userId: string, templateId: string) {
    return this.templatesCommandService.likeTemplate(userId, templateId);
  }

  unlikeTemplate(userId: string, templateId: string) {
    return this.templatesCommandService.unlikeTemplate(userId, templateId);
  }

  registerCopyEvent(params: { templateId: string; userAgent?: string; ip?: string }) {
    return this.templatesCommandService.registerCopyEvent(params);
  }

  moderateTemplateByAdmin(params: {
    templateId: string;
    decision: 'approve' | 'deny';
    message?: string;
  }) {
    return this.templatesModerationService.moderateTemplateByAdmin(params);
  }

  sendTemplateForModerationReview(templateId: string, chatId?: string) {
    return this.templatesModerationService.sendTemplateForModerationReview(templateId, chatId);
  }

  sendPendingModerationList(chatId?: string) {
    return this.templatesModerationService.sendPendingModerationList(chatId);
  }
}
