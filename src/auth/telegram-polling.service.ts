import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TemplatesService } from '../templates/templates.service';
import { AuthService } from './auth.service';

type TelegramUpdate = {
  update_id: number;
  message?: {
    text?: string;
    chat?: { id: number };
    from?: {
      id: number;
      username?: string;
      first_name?: string;
      last_name?: string;
    };
  };
  callback_query?: {
    id: string;
    data?: string;
    message?: { chat?: { id: number } };
  };
};

type TelegramGetUpdatesResponse = {
  ok: boolean;
  result: TelegramUpdate[];
};

const USER_MENU = {
  profile: '👤 Профиль',
  templates: '🧩 Мои шаблоны',
  support: '🛟 Поддержка',
} as const;

@Injectable()
export class TelegramPollingService implements OnModuleInit, OnModuleDestroy {
  private intervalRef: NodeJS.Timeout | null = null;
  private isPolling = false;
  private nextOffset = 0;
  private readonly pendingDenyReasonByChat = new Map<string, string>();
  private readonly pendingSupportQuestionByChat = new Map<string, string>();
  private readonly supportDailyCounters = new Map<
    string,
    { day: string; count: number }
  >();

  constructor(
    private readonly configService: ConfigService,
    private readonly authService: AuthService,
    private readonly templatesService: TemplatesService,
  ) {}

  async onModuleInit() {
    const enabled = this.configService.get<boolean>(
      'AUTH_TELEGRAM_POLLING_ENABLED',
      false,
    );
    if (!enabled) return;

    const token =
      this.configService.get<string>('AUTH_TELEGRAM_BOT_TOKEN')?.trim() ?? '';
    if (!token) {
      console.error(
        'Telegram polling enabled, but AUTH_TELEGRAM_BOT_TOKEN is empty.',
      );
      return;
    }

    await this.deleteWebhook(token);

    const intervalMs = this.configService.get<number>(
      'AUTH_TELEGRAM_POLLING_INTERVAL_MS',
      2000,
    );
    await this.pollOnce();
    this.intervalRef = setInterval(() => void this.pollOnce(), intervalMs);
  }

  onModuleDestroy() {
    if (this.intervalRef) {
      clearInterval(this.intervalRef);
      this.intervalRef = null;
    }
  }

  private async pollOnce() {
    if (this.isPolling) return;

    this.isPolling = true;
    try {
      const token =
        this.configService.get<string>('AUTH_TELEGRAM_BOT_TOKEN')?.trim() ?? '';
      if (!token) return;

      const url = new URL(`https://api.telegram.org/bot${token}/getUpdates`);
      if (this.nextOffset > 0) {
        url.searchParams.set('offset', String(this.nextOffset));
      }

      url.searchParams.set('timeout', '0');
      url.searchParams.set(
        'allowed_updates',
        JSON.stringify(['message', 'callback_query']),
      );

      const response = await fetch(url.toString(), { method: 'GET' });
      if (!response.ok) return;

      const payload =
        (await response.json()) as TelegramGetUpdatesResponse | null;
      const updates = payload?.result ?? [];

      for (const update of updates) {
        this.nextOffset = Math.max(this.nextOffset, update.update_id + 1);
        await this.handleUpdate(update);
      }
    } catch (error) {
      console.error('Telegram polling failed', error);
    } finally {
      this.isPolling = false;
    }
  }

  private async handleUpdate(update: TelegramUpdate) {
    if (update.callback_query) {
      await this.handleAdminCallback(update);
      return;
    }

    const text = update.message?.text?.trim();
    const from = update.message?.from;
    const chatId = String(update.message?.chat?.id ?? '');
    if (!text || !from) return;

    const adminChatId =
      this.configService.get<string>('AUTH_TELEGRAM_ADMIN_CHAT_ID')?.trim() ??
      '';
    if (adminChatId && chatId === adminChatId) {
      const handled = await this.handleAdminModerationCommand(
        text,
        adminChatId,
      );
      if (handled) return;
    }

    const botToken =
      this.configService.get<string>('AUTH_TELEGRAM_BOT_TOKEN')?.trim() ?? '';
    if (!botToken) return;

    if (/^\/menu$/i.test(text)) {
      await this.sendUserMainMenu(
        botToken,
        chatId,
        `Меню доступно 👇\n\nВыберите нужный раздел.`,
      );
      return;
    }

    if (text === USER_MENU.profile) {
      await this.sendUserProfile(botToken, chatId, String(from.id));
      return;
    }

    if (text === USER_MENU.templates) {
      await this.sendUserTemplates(botToken, chatId, String(from.id));
      return;
    }

    const awaitingSupportUser = this.pendingSupportQuestionByChat.get(chatId);
    if (awaitingSupportUser && !text.startsWith('/')) {
      await this.forwardSupportQuestion({
        botToken,
        chatId,
        text,
        from,
      });
      return;
    }

    if (/^\/cancelsupport$/i.test(text)) {
      this.pendingSupportQuestionByChat.delete(chatId);
      await this.sendBotMessage(
        botToken,
        chatId,
        'Запрос в поддержку отменён. Если нужно, отправьте /support снова.',
      );
      return;
    }

    if (
      text === USER_MENU.support ||
      /^\/support$/i.test(text) ||
      /^\/start\s+support$/i.test(text)
    ) {
      const limitError = this.getSupportLimitError(String(from.id));
      if (limitError) {
        await this.sendBotMessage(botToken, chatId, limitError);
        return;
      }

      this.pendingSupportQuestionByChat.set(chatId, String(from.id));
      await this.sendBotMessage(
        botToken,
        chatId,
        'Поддержка на связи.\n\nНапишите свой вопрос одним сообщением. ' +
          'Мы передадим его команде и ответим вам в Telegram.\n\n' +
          'Если передумали, отправьте /cancelsupport.',
      );
      return;
    }

    if (!text.startsWith('/start')) return;

    const [, payload] = text.split(' ', 2);
    if (!payload || !payload.startsWith('login_')) {
      await this.sendUserMainMenu(
        botToken,
        chatId,
        '👋 Привет! Я помогу войти в аккаунт.\n\n' +
          'Откройте сайт и нажмите «Войти через Telegram», после этого я пришлю инструкции ✨\n\n' +
          'Нужна помощь? Нажмите «🛟 Поддержка».',
      );
      return;
    }

    const challengeId = payload.replace('login_', '').trim();
    if (!challengeId) return;

    const expectedSecret = this.configService.getOrThrow<string>(
      'AUTH_TELEGRAM_BOT_CONFIRM_SECRET',
    );

    try {
      await this.authService.confirmTelegramLoginFromBot(
        {
          challengeId,
          telegramId: String(from.id),
          username: from.username,
          firstname: from.first_name,
          lastname: from.last_name,
        },
        expectedSecret,
      );
    } catch {
      // ignore invalid/expired challenge
    }
  }

  private async forwardSupportQuestion(params: {
    botToken: string;
    chatId: string;
    text: string;
    from: NonNullable<NonNullable<TelegramUpdate['message']>['from']>;
  }) {
    const { botToken, chatId, text, from } = params;
    const supportChatId =
      this.configService.get<string>('AUTH_TELEGRAM_SUPPORT_CHAT_ID')?.trim() ||
      this.configService.get<string>('AUTH_TELEGRAM_ADMIN_CHAT_ID')?.trim() ||
      '';

    if (!supportChatId) {
      await this.sendBotMessage(
        botToken,
        chatId,
        'Сервис поддержки временно недоступен. Попробуйте позже.',
      );
      this.pendingSupportQuestionByChat.delete(chatId);
      return;
    }

    const limitError = this.getSupportLimitError(String(from.id));
    if (limitError) {
      await this.sendBotMessage(botToken, chatId, limitError);
      this.pendingSupportQuestionByChat.delete(chatId);
      return;
    }

    const usernamePart = from.username ? `@${from.username}` : 'без username';
    const senderName =
      [from.first_name, from.last_name].filter(Boolean).join(' ').trim() ||
      'Без имени';

    const supportText = [
      'Новое сообщение в поддержку',
      `Пользователь: ${senderName}`,
      `Username: ${usernamePart}`,
      `Telegram ID: ${from.id}`,
      '',
      text,
    ].join('\n');

    await this.sendBotMessage(botToken, supportChatId, supportText);
    this.commitSupportCounter(String(from.id));
    this.pendingSupportQuestionByChat.delete(chatId);

    await this.sendBotMessage(
      botToken,
      chatId,
      'Спасибо! Ваше сообщение отправлено в поддержку. ' +
        'Мы свяжемся с вами в этом чате.',
    );
    await this.sendUserMainMenu(botToken, chatId, 'Меню обновлено 👇');
  }

  private getSupportLimitError(telegramId: string) {
    const dayKey = this.getCurrentDayKey();
    const limit = this.configService.get<number>(
      'AUTH_TELEGRAM_SUPPORT_DAILY_LIMIT',
      1,
    );
    const state = this.supportDailyCounters.get(telegramId);
    const countToday = state && state.day === dayKey ? state.count : 0;

    if (countToday < limit) return null;

    return (
      'Лимит обращений исчерпан: можно отправлять только 1 сообщение в поддержку в сутки. ' +
      'Попробуйте завтра.'
    );
  }

  private commitSupportCounter(telegramId: string) {
    const dayKey = this.getCurrentDayKey();
    const state = this.supportDailyCounters.get(telegramId);
    if (!state || state.day !== dayKey) {
      this.supportDailyCounters.set(telegramId, { day: dayKey, count: 1 });
      return;
    }

    this.supportDailyCounters.set(telegramId, {
      day: dayKey,
      count: state.count + 1,
    });
  }

  private getCurrentDayKey() {
    return new Date().toISOString().slice(0, 10);
  }

  private getStatusLabel(status: string) {
    if (status === 'pending') return 'На рассмотрении';
    if (status === 'published') return 'Опубликован';
    if (status === 'denied') return 'Отклонён';
    if (status === 'archived') return 'В архиве';
    return status;
  }

  private async sendUserProfile(
    botToken: string,
    chatId: string,
    telegramId: string,
  ) {
    const user = await this.authService.getUserByTelegramId(telegramId);
    if (!user) {
      await this.sendBotMessage(
        botToken,
        chatId,
        'Профиль не найден.\n\nЗайдите на сайт и авторизуйтесь через Telegram, чтобы мы связали аккаунт.',
      );
      return;
    }

    const counts = await this.templatesService.getUserTemplateStatusSummary(
      user.id,
    );
    const fullName =
      [user.firstname, user.lastname].filter(Boolean).join(' ').trim() ||
      'Без имени';
    const username = user.username ? `@${user.username}` : '—';

    const text = [
      '👤 Ваш профиль',
      `Имя: ${fullName}`,
      `Username: ${username}`,
      `О себе: ${user.description?.trim() || 'не указано'}`,
      '',
      '📊 Шаблоны по статусам:',
      `• На рассмотрении: ${counts.pending}`,
      `• Опубликовано: ${counts.published}`,
      `• Отклонено: ${counts.denied}`,
      `• В архиве: ${counts.archived}`,
    ].join('\n');

    await this.sendBotMessage(botToken, chatId, text);
  }

  private async sendUserTemplates(
    botToken: string,
    chatId: string,
    telegramId: string,
  ) {
    const user = await this.authService.getUserByTelegramId(telegramId);
    if (!user) {
      await this.sendBotMessage(
        botToken,
        chatId,
        'Не вижу привязанный аккаунт.\n\nСначала авторизуйтесь на сайте через Telegram.',
      );
      return;
    }

    const latest = await this.templatesService.getUserLatestTemplates(
      user.id,
      5,
    );
    if (latest.length === 0) {
      await this.sendBotMessage(
        botToken,
        chatId,
        'У вас пока нет шаблонов.\n\nДобавьте первый шаблон на странице «Предложения» на сайте.',
      );
      return;
    }

    const text = [
      '🧩 Ваши последние шаблоны:',
      ...latest.map((item, index) => {
        const status = this.getStatusLabel(item.status);
        return `${index + 1}. ${item.name}\nСтатус: ${status}\nЛайки: ${item.likesCount}`;
      }),
    ].join('\n\n');

    await this.sendBotMessage(botToken, chatId, text);
  }

  private buildUserMenuKeyboard() {
    return {
      keyboard: [
        [{ text: USER_MENU.profile }, { text: USER_MENU.templates }],
        [{ text: USER_MENU.support }],
      ],
      resize_keyboard: true,
      is_persistent: true,
    };
  }

  private async sendUserMainMenu(
    botToken: string,
    chatId: string,
    text: string,
  ) {
    await this.sendBotMessage(
      botToken,
      chatId,
      text,
      this.buildUserMenuKeyboard(),
    );
  }

  private async handleAdminCallback(update: TelegramUpdate) {
    const callback = update.callback_query;
    if (!callback?.data) return;

    const botToken =
      this.configService.get<string>('AUTH_TELEGRAM_BOT_TOKEN')?.trim() ?? '';
    const adminChatId =
      this.configService.get<string>('AUTH_TELEGRAM_ADMIN_CHAT_ID')?.trim() ??
      '';
    const chatId = String(callback.message?.chat?.id ?? '');

    if (!botToken || !adminChatId || chatId !== adminChatId) return;

    const match = callback.data.match(
      /^mod:(show|approve|deny):([a-f0-9-]{36})$/i,
    );
    if (!match) {
      await this.answerCallbackQuery(
        botToken,
        callback.id,
        'Неизвестное действие.',
      );
      return;
    }

    const [, action, templateId] = match;

    try {
      if (action === 'show') {
        await this.templatesService.sendTemplateForModerationReview(
          templateId,
          adminChatId,
        );
        await this.answerCallbackQuery(botToken, callback.id, 'Показал код.');
        return;
      }

      if (action === 'approve') {
        await this.templatesService.moderateTemplateByAdmin({
          templateId,
          decision: 'approve',
        });
        await this.sendBotMessage(
          botToken,
          adminChatId,
          `Template ${templateId} approved.`,
        );
        await this.answerCallbackQuery(botToken, callback.id, 'Одобрено.');
        return;
      }

      this.pendingDenyReasonByChat.set(adminChatId, templateId);
      await this.sendBotMessage(
        botToken,
        adminChatId,
        `Введите причину отказа для ${templateId}.\nОтправьте /canceldeny для отмены.`,
      );
      await this.answerCallbackQuery(
        botToken,
        callback.id,
        'Ожидаю причину отказа.',
      );
    } catch {
      await this.answerCallbackQuery(botToken, callback.id, 'Ошибка действия.');
    }
  }

  private async handleAdminModerationCommand(
    text: string,
    adminChatId: string,
  ) {
    const botToken =
      this.configService.get<string>('AUTH_TELEGRAM_BOT_TOKEN')?.trim() ?? '';
    if (!botToken || !adminChatId) return false;

    const pendingTemplateId = this.pendingDenyReasonByChat.get(adminChatId);
    if (pendingTemplateId) {
      if (/^\/canceldeny$/i.test(text)) {
        this.pendingDenyReasonByChat.delete(adminChatId);
        await this.sendBotMessage(
          botToken,
          adminChatId,
          'Отклонение отменено.',
        );
        return true;
      }

      if (text.startsWith('/')) {
        await this.sendBotMessage(
          botToken,
          adminChatId,
          'Сейчас ожидается причина отказа. Введите текст или /canceldeny.',
        );
        return true;
      }

      try {
        await this.templatesService.moderateTemplateByAdmin({
          templateId: pendingTemplateId,
          decision: 'deny',
          message: text,
        });
        await this.sendBotMessage(
          botToken,
          adminChatId,
          `Template ${pendingTemplateId} denied.`,
        );
      } catch {
        await this.sendBotMessage(
          botToken,
          adminChatId,
          `Failed to deny ${pendingTemplateId}.`,
        );
      } finally {
        this.pendingDenyReasonByChat.delete(adminChatId);
      }
      return true;
    }

    if (/^\/pending$/i.test(text)) {
      try {
        await this.templatesService.sendPendingModerationList(adminChatId);
      } catch {
        await this.sendBotMessage(
          botToken,
          adminChatId,
          'Failed to load pending moderation list.',
        );
      }
      return true;
    }

    const showMatch = text.match(/^\/show\s+([a-f0-9-]{36})$/i);
    if (showMatch) {
      const [, templateId] = showMatch;
      try {
        await this.templatesService.sendTemplateForModerationReview(
          templateId,
          adminChatId,
        );
      } catch {
        await this.sendBotMessage(
          botToken,
          adminChatId,
          `Failed to load template ${templateId}.`,
        );
      }
      return true;
    }

    const approveMatch = text.match(/^\/approve\s+([a-f0-9-]{36})$/i);
    if (approveMatch) {
      const [, templateId] = approveMatch;
      try {
        await this.templatesService.moderateTemplateByAdmin({
          templateId,
          decision: 'approve',
        });
        await this.sendBotMessage(
          botToken,
          adminChatId,
          `Template ${templateId} approved.`,
        );
      } catch {
        await this.sendBotMessage(
          botToken,
          adminChatId,
          `Failed to approve ${templateId}.`,
        );
      }
      return true;
    }

    const denyMatch = text.match(/^\/deny\s+([a-f0-9-]{36})\s+(.+)$/i);
    if (denyMatch) {
      const [, templateId, message] = denyMatch;
      try {
        await this.templatesService.moderateTemplateByAdmin({
          templateId,
          decision: 'deny',
          message,
        });
        await this.sendBotMessage(
          botToken,
          adminChatId,
          `Template ${templateId} denied.`,
        );
      } catch {
        await this.sendBotMessage(
          botToken,
          adminChatId,
          `Failed to deny ${templateId}.`,
        );
      }
      return true;
    }

    return false;
  }

  private async deleteWebhook(token: string) {
    try {
      await fetch(`https://api.telegram.org/bot${token}/deleteWebhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ drop_pending_updates: false }),
      });
    } catch (error) {
      console.error('Failed to delete Telegram webhook before polling', error);
    }
  }

  private async answerCallbackQuery(
    botToken: string,
    callbackId: string,
    text: string,
  ) {
    try {
      await fetch(
        `https://api.telegram.org/bot${botToken}/answerCallbackQuery`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            callback_query_id: callbackId,
            text,
            show_alert: false,
          }),
        },
      );
    } catch {
      // ignore callback errors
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
      // ignore bot send errors
    }
  }
}
