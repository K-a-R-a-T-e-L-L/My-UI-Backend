import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { RATE_LIMIT_META_KEY } from './rate-limit.decorator';
import { RateLimitOptions } from './rate-limit.types';
import { RateLimitService } from './rate-limit.service';

type RequestWithUser = Request & { user?: { sub?: string } };

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly rateLimitService: RateLimitService,
  ) {}

  canActivate(context: ExecutionContext) {
    const options = this.reflector.get<RateLimitOptions | undefined>(
      RATE_LIMIT_META_KEY,
      context.getHandler(),
    );
    if (!options) {
      return true;
    }

    const req = context.switchToHttp().getRequest<RequestWithUser>();
    const scope = options.scope ?? 'ip';
    const actorKey = this.resolveActorKey(scope, req);
    const key = `${options.name ?? context.getHandler().name}:${actorKey}`;

    const result = this.rateLimitService.consume(key, options.limit, options.windowSec);
    if (!result.allowed) {
      throw new HttpException(
        `Слишком много запросов. Повторите через ${result.retryAfterSec} сек.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }

  private resolveActorKey(scope: NonNullable<RateLimitOptions['scope']>, req: RequestWithUser) {
    const ip = req.ip?.trim() || 'unknown_ip';
    const userId = req.user?.sub?.trim() || 'anonymous';

    if (scope === 'user') {
      return userId;
    }
    if (scope === 'ip_user') {
      return `${ip}:${userId}`;
    }
    if (scope === 'ip_template') {
      const templateId = req.params?.templateId ?? 'unknown_template';
      return `${ip}:${templateId}`;
    }

    return ip;
  }
}
