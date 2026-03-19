import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type TelegramProfile = {
  username: string | null;
  firstname: string | null;
  lastname: string | null;
  bio: string | null;
  avatarUrl: string | null;
};

@Injectable()
export class AuthTelegramService {
  constructor(private readonly configService: ConfigService) {}

  async fetchTelegramProfile(telegramId: string): Promise<TelegramProfile> {
    const botToken = this.configService.get<string>('AUTH_TELEGRAM_BOT_TOKEN')?.trim() ?? '';

    if (!botToken) {
      return {
        username: null,
        firstname: null,
        lastname: null,
        bio: null,
        avatarUrl: null,
      };
    }

    let username: string | null = null;
    let firstname: string | null = null;
    let lastname: string | null = null;
    let bio: string | null = null;

    try {
      const chatResponse = await fetch(
        `https://api.telegram.org/bot${botToken}/getChat?chat_id=${telegramId}`,
      );
      if (chatResponse.ok) {
        const chatPayload = (await chatResponse.json()) as {
          ok: boolean;
          result?: {
            username?: string;
            first_name?: string;
            last_name?: string;
            bio?: string;
          };
        };

        const chat = chatPayload.result;
        username = chat?.username ?? null;
        firstname = chat?.first_name ?? null;
        lastname = chat?.last_name ?? null;
        bio = chat?.bio ?? null;
      }
    } catch {
      // ignore telegram profile fetch errors
    }

    const avatarUrl = await this.fetchTelegramAvatarUrl(botToken, telegramId);

    return {
      username,
      firstname,
      lastname,
      bio,
      avatarUrl,
    };
  }

  async sendTelegramConfirmationMessage(telegramId: string) {
    const botToken = this.configService.get<string>('AUTH_TELEGRAM_BOT_TOKEN')?.trim() ?? '';
    if (!botToken) {
      return;
    }

    try {
      await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: telegramId,
          text:
            '✅ Готово! Вход подтверждён.\n\n' +
            'Возвращайтесь на сайт — профиль уже доступен ✨',
        }),
      });
    } catch (error) {
      console.error('Failed to send Telegram confirmation message', error);
    }
  }

  async sendTelegramLoginCode(telegramId: string, code: string, ttlMinutes: number) {
    const botToken = this.configService.get<string>('AUTH_TELEGRAM_BOT_TOKEN')?.trim() ?? '';
    if (!botToken) {
      return;
    }

    try {
      await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: telegramId,
          parse_mode: 'HTML',
          text:
            '🔐 <b>Код подтверждения входа</b>\n\n' +
            `<code>${code}</code>\n\n` +
            `⏳ Код действует ${ttlMinutes} минут.`,
          reply_markup: {
            inline_keyboard: [
              [
                {
                  text: '📋 Скопировать код',
                  copy_text: {
                    text: code,
                  },
                },
              ],
            ],
          },
        }),
      });
    } catch (error) {
      console.error('Failed to send Telegram login code', error);
    }
  }

  async sendTelegramAccountExistsMessage(telegramId: string) {
    const botToken = this.configService.get<string>('AUTH_TELEGRAM_BOT_TOKEN')?.trim() ?? '';
    if (!botToken) {
      return;
    }

    try {
      await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: telegramId,
          text:
            'ℹ️ Аккаунт уже зарегистрирован.\n\n' +
            'Для входа используйте на сайте режим "Вход": username + код из Telegram.',
        }),
      });
    } catch (error) {
      console.error('Failed to send Telegram account-exists message', error);
    }
  }

  private async fetchTelegramAvatarUrl(botToken: string, telegramId: string) {
    try {
      const photosResponse = await fetch(
        `https://api.telegram.org/bot${botToken}/getUserProfilePhotos?user_id=${telegramId}&limit=1`,
      );
      if (!photosResponse.ok) {
        return null;
      }

      const photosPayload = (await photosResponse.json()) as {
        ok: boolean;
        result?: {
          photos?: Array<Array<{ file_id: string }>>;
        };
      };

      const fileId = photosPayload.result?.photos?.[0]?.[0]?.file_id;
      if (!fileId) {
        return null;
      }

      const fileResponse = await fetch(
        `https://api.telegram.org/bot${botToken}/getFile?file_id=${fileId}`,
      );
      if (!fileResponse.ok) {
        return null;
      }

      const filePayload = (await fileResponse.json()) as {
        ok: boolean;
        result?: { file_path?: string };
      };

      const filePath = filePayload.result?.file_path;
      if (!filePath) {
        return null;
      }

      return `https://api.telegram.org/file/bot${botToken}/${filePath}`;
    } catch {
      return null;
    }
  }
}
