import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Repository } from 'typeorm';
import { TemplateEntity } from '../entities/template.entity';
import { TemplateStatus } from '../entities/template-status.enum';
import { mapTemplateResponse } from '../lib/template-response.mapper';

@Injectable()
export class TemplatesModerationService {
  constructor(
    @InjectRepository(TemplateEntity)
    private readonly templatesRepository: Repository<TemplateEntity>,
    private readonly configService: ConfigService,
  ) {}

  async moderateTemplateByAdmin(params: {
    templateId: string;
    decision: 'approve' | 'deny';
    message?: string;
  }) {
    const template = await this.templatesRepository.findOne({
      where: { id: params.templateId },
      relations: { author: true, category: true },
    });
    if (!template) throw new NotFoundException('Template not found');

    if (params.decision === 'approve') {
      template.status = TemplateStatus.PUBLISHED;
      template.message = null;
    } else {
      template.status = TemplateStatus.DENIED;
      template.message = params.message?.trim() || 'Отклонено модератором';
    }

    const saved = await this.templatesRepository.save(template);
    await this.notifyUserAboutModerationDecision(saved, params.decision);
    return mapTemplateResponse(saved, false);
  }

  async sendTemplateForModerationReview(templateId: string, chatId?: string) {
    const template = await this.templatesRepository.findOne({
      where: { id: templateId },
      relations: { author: true, category: true },
    });
    if (!template) throw new NotFoundException('Template not found');

    const botToken = this.configService.get<string>('AUTH_TELEGRAM_BOT_TOKEN')?.trim() ?? '';
    const targetChatId =
      chatId ?? this.configService.get<string>('AUTH_TELEGRAM_ADMIN_CHAT_ID')?.trim() ?? '';
    if (!botToken || !targetChatId) return;

    await this.sendCodeForModeration(
      botToken,
      targetChatId,
      template.id,
      template.name,
      template.code,
    );
  }

  async sendPendingModerationList(chatId?: string) {
    const botToken = this.configService.get<string>('AUTH_TELEGRAM_BOT_TOKEN')?.trim() ?? '';
    const targetChatId =
      chatId ?? this.configService.get<string>('AUTH_TELEGRAM_ADMIN_CHAT_ID')?.trim() ?? '';
    if (!botToken || !targetChatId) return;

    const pendingTemplates = await this.templatesRepository.find({
      where: { status: TemplateStatus.PENDING },
      relations: { author: true, category: true },
      order: { createdAt: 'DESC' },
      take: 50,
    });

    if (pendingTemplates.length === 0) {
      await this.sendBotMessage(botToken, targetChatId, 'Заявок на модерацию сейчас нет.');
      return;
    }

    await this.sendBotMessage(
      botToken,
      targetChatId,
      `Текущие заявки на модерацию: ${pendingTemplates.length}`,
    );

    for (let index = 0; index < pendingTemplates.length; index += 1) {
      const item = pendingTemplates[index];
      const text = [
        `${index + 1}. ${item.name}`,
        `ID: ${item.id}`,
        `Автор: @${item.author.username ?? 'unknown'}`,
        `Категория: ${item.category.nameRu}`,
      ].join('\n');

      await this.sendBotMessage(botToken, targetChatId, text, {
        inline_keyboard: [
          [
            { text: 'Показать код', callback_data: `mod:show:${item.id}` },
            { text: 'Одобрить', callback_data: `mod:approve:${item.id}` },
          ],
          [{ text: 'Отклонить', callback_data: `mod:deny:${item.id}` }],
        ],
      });
    }
  }

  async notifyTemplateForModeration(template: TemplateEntity) {
    const botToken = this.configService.get<string>('AUTH_TELEGRAM_BOT_TOKEN')?.trim() ?? '';
    const adminChatId =
      this.configService.get<string>('AUTH_TELEGRAM_ADMIN_CHAT_ID')?.trim() ?? '';
    if (!botToken || !adminChatId) return;

    await this.sendTemplateModerationBundle(botToken, adminChatId, template);
  }

  async notifyUserAboutPendingStatus(template: TemplateEntity) {
    const botToken = this.configService.get<string>('AUTH_TELEGRAM_BOT_TOKEN')?.trim() ?? '';
    if (!botToken) return;

    const chatId = template.author.telegramId;
    const text = `Шаблон "${template.name}" отправлен на модерацию.\nСтатус: pending (на рассмотрении).`;
    await this.sendBotMessage(botToken, chatId, text);
  }

  private async notifyUserAboutModerationDecision(
    template: TemplateEntity,
    decision: 'approve' | 'deny',
  ) {
    const botToken = this.configService.get<string>('AUTH_TELEGRAM_BOT_TOKEN')?.trim() ?? '';
    if (!botToken) return;

    const chatId = template.author.telegramId;
    const text =
      decision === 'approve'
        ? `Шаблон "${template.name}" одобрен и опубликован.`
        : `Шаблон "${template.name}" отклонен. Причина: ${template.message ?? 'не указана'}`;

    await this.sendBotMessage(botToken, chatId, text);
  }

  private async sendTemplateModerationBundle(
    botToken: string,
    chatId: string,
    template: TemplateEntity,
  ) {
    const risks = this.detectPotentialRisks(template.code);
    const risksText = risks.length > 0 ? risks.join(', ') : 'не обнаружены';
    const header = [
      'Новый шаблон на модерации',
      `ID: ${template.id}`,
      `Название: ${template.name}`,
      `Категория: ${template.category.nameRu}`,
      `Автор: @${template.author.username ?? 'unknown'} (${template.author.id})`,
      `Теги: ${template.tags.join(', ') || '—'}`,
      `Быстрые флаги риска: ${risksText}`,
    ].join('\n');

    const replyMarkup = {
      inline_keyboard: [
        [
          { text: 'Показать код', callback_data: `mod:show:${template.id}` },
          { text: 'Одобрить', callback_data: `mod:approve:${template.id}` },
        ],
        [{ text: 'Отклонить', callback_data: `mod:deny:${template.id}` }],
      ],
    };

    const sentPhoto = await this.sendPreviewPhotoForModeration(
      botToken,
      chatId,
      template.preview,
      header,
      replyMarkup,
    );

    if (!sentPhoto) {
      await this.sendBotMessage(botToken, chatId, header, replyMarkup);
    }
  }

  private detectPotentialRisks(code: string) {
    const checks: Array<{ label: string; pattern: RegExp }> = [
      { label: 'eval', pattern: /\beval\s*\(/i },
      { label: 'Function()', pattern: /\bnew\s+Function\s*\(/i },
      { label: 'child_process', pattern: /\bchild_process\b/i },
      { label: 'process/env', pattern: /\bprocess\.(env|argv)\b/i },
      { label: 'localStorage/sessionStorage', pattern: /\b(localStorage|sessionStorage)\b/i },
      { label: 'http fetch', pattern: /\b(fetch|axios|XMLHttpRequest).{0,80}http:\/\//i },
    ];
    return checks.filter((check) => check.pattern.test(code)).map((check) => check.label);
  }

  private buildCodePreview(code: string) {
    const previewLines = code.split('\n').slice(0, 40).join('\n');
    return previewLines.length > 3500 ? `${previewLines.slice(0, 3500)}\n...` : previewLines;
  }

  private buildCodeFileName(templateName: string) {
    const base = templateName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);

    return `${base || 'template'}-code.txt`;
  }

  private isExternalLink(value: string) {
    return /^https?:\/\/\S+$/i.test(value.trim());
  }

  private async sendCodeForModeration(
    botToken: string,
    chatId: string,
    templateId: string,
    templateName: string,
    code: string,
  ) {
    if (this.isExternalLink(code)) {
      await this.sendBotMessage(botToken, chatId, `Исходник (ссылка):\n${code}\n\nID: ${templateId}`);
      return;
    }

    const codePreview = this.buildCodePreview(code);
    await this.sendBotMessage(
      botToken,
      chatId,
      `Предпросмотр кода (первые строки):\n\n${codePreview}`,
    );

    await this.sendBotDocument(
      botToken,
      chatId,
      this.buildCodeFileName(templateName),
      code,
      `Полный код шаблона ${templateId}`,
    );
  }

  private async sendPreviewPhotoForModeration(
    botToken: string,
    chatId: string,
    preview: string | null | undefined,
    caption: string,
    replyMarkup?: unknown,
  ) {
    if (!preview) return false;

    const isExternal = /^https?:\/\/\S+$/i.test(preview.trim());

    try {
      const formData = new FormData();
      formData.append('chat_id', chatId);
      formData.append('caption', caption.slice(0, 1024));
      if (replyMarkup) {
        formData.append('reply_markup', JSON.stringify(replyMarkup));
      }

      if (isExternal) {
        formData.append('photo', preview.trim());
      } else {
        const normalized = preview.replace(/^\/+/, '');
        const absolutePath = join(process.cwd(), normalized);
        const fileBuffer = await readFile(absolutePath);
        const file = new Blob([fileBuffer], { type: 'image/*' });
        const filename = normalized.split('/').pop() || 'preview.jpg';
        formData.append('photo', file, filename);
      }

      const response = await fetch(
        `https://api.telegram.org/bot${botToken}/sendPhoto`,
        {
          method: 'POST',
          body: formData,
        },
      );

      return response.ok;
    } catch {
      return false;
    }
  }

  private async sendBotMessage(
    botToken: string,
    chatId: string,
    text: string,
    replyMarkup?: unknown,
  ) {
    try {
      await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          disable_web_page_preview: true,
          reply_markup: replyMarkup,
        }),
      });
    } catch {
      // ignore bot errors
    }
  }

  private async sendBotDocument(
    botToken: string,
    chatId: string,
    filename: string,
    content: string,
    caption?: string,
  ) {
    try {
      const formData = new FormData();
      formData.append('chat_id', chatId);
      if (caption) formData.append('caption', caption);

      const file = new Blob([content], { type: 'text/plain' });
      formData.append('document', file, filename);

      await fetch(`https://api.telegram.org/bot${botToken}/sendDocument`, {
        method: 'POST',
        body: formData,
      });
    } catch {
      // ignore bot errors
    }
  }
}
