import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import type { Request } from 'express';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { JwtAccessPayload } from '../auth/auth.types';
import { JwtAccessGuard } from '../auth/guards/jwt-access.guard';
import { RateLimit } from '../common/rate-limit/rate-limit.decorator';
import { isAllowedImageSignature } from '../common/upload/image-signature.util';
import { CreateTemplateDto } from './dto/create-template.dto';
import { QueryTemplatesDto } from './dto/query-templates.dto';
import { UpdateTemplateDto } from './dto/update-template.dto';
import { TemplatesService } from './templates.service';

type AuthenticatedRequest = Request & { user: JwtAccessPayload };
type UploadedImageFile = { filename: string; mimetype: string; path: string };

@Controller('templates')
export class TemplatesController {
  constructor(
    private readonly templatesService: TemplatesService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  @Get('categories')
  @RateLimit({ name: 'templates_categories', limit: 120, windowSec: 60, scope: 'ip' })
  getCategories() {
    return this.templatesService.getCategories();
  }

  @Get()
  @RateLimit({ name: 'templates_list', limit: 120, windowSec: 60, scope: 'ip' })
  getTemplates(@Query() query: QueryTemplatesDto, @Req() req: Request) {
    const currentUserId = this.extractOptionalUserId(req);
    return this.templatesService.listTemplates(query, currentUserId);
  }

  @Get('me/list')
  @UseGuards(JwtAccessGuard)
  @RateLimit({ name: 'templates_me_list', limit: 60, windowSec: 60, scope: 'user' })
  getMyTemplates(
    @Req() req: AuthenticatedRequest,
    @Query() query: QueryTemplatesDto,
  ) {
    return this.templatesService.getMyTemplates(req.user.sub, query);
  }

  @Get('me/favorites')
  @UseGuards(JwtAccessGuard)
  @RateLimit({ name: 'templates_me_favorites', limit: 60, windowSec: 60, scope: 'user' })
  getMyFavorites(
    @Req() req: AuthenticatedRequest,
    @Query() query: QueryTemplatesDto,
  ) {
    return this.templatesService.getMyFavorites(req.user.sub, query);
  }

  @Get(':templateId')
  @RateLimit({ name: 'template_by_id', limit: 120, windowSec: 60, scope: 'ip' })
  getTemplateById(@Param('templateId') templateId: string) {
    return this.templatesService.getTemplateById(templateId);
  }

  @Post()
  @UseGuards(JwtAccessGuard)
  @RateLimit({ name: 'template_create', limit: 10, windowSec: 3600, scope: 'user' })
  createTemplate(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateTemplateDto,
  ) {
    return this.templatesService.createTemplate(req.user.sub, dto);
  }

  @Post('preview/upload')
  @UseGuards(JwtAccessGuard)
  @RateLimit({ name: 'template_preview_upload', limit: 20, windowSec: 3600, scope: 'user' })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: (_req, _file, cb) => {
          const destination = join(process.cwd(), 'uploads', 'templates', 'previews');
          mkdirSync(destination, { recursive: true });
          cb(null, destination);
        },
        filename: (_req, file, cb) => {
          const extension = extname(file.originalname).toLowerCase();
          const safeExtension = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(extension)
            ? extension
            : '.jpg';
          cb(null, `${Date.now()}-${randomBytes(8).toString('hex')}${safeExtension}`);
        },
      }),
      limits: {
        fileSize: 10 * 1024 * 1024,
      },
    }),
  )
  async uploadPreview(@UploadedFile() file?: UploadedImageFile) {
    if (!file) {
      throw new BadRequestException('Preview file is required');
    }

    if (!file.mimetype.startsWith('image/')) {
      throw new BadRequestException('Only image files are allowed');
    }

    const isAllowed = await isAllowedImageSignature(file.path);
    if (!isAllowed) {
      await unlink(file.path).catch(() => undefined);
      throw new BadRequestException('Unsupported or invalid image file');
    }

    return this.templatesService.uploadPreview(file.filename);
  }

  @Patch(':templateId')
  @UseGuards(JwtAccessGuard)
  @RateLimit({ name: 'template_update', limit: 30, windowSec: 3600, scope: 'user' })
  updateTemplate(
    @Req() req: AuthenticatedRequest,
    @Param('templateId') templateId: string,
    @Body() dto: UpdateTemplateDto,
  ) {
    return this.templatesService.updateTemplate(req.user.sub, templateId, dto);
  }

  @Delete(':templateId')
  @UseGuards(JwtAccessGuard)
  @RateLimit({ name: 'template_delete', limit: 20, windowSec: 3600, scope: 'user' })
  deleteTemplate(
    @Req() req: AuthenticatedRequest,
    @Param('templateId') templateId: string,
  ) {
    return this.templatesService.deleteTemplate(req.user.sub, templateId);
  }

  @Post(':templateId/publish-request')
  @UseGuards(JwtAccessGuard)
  @RateLimit({ name: 'template_publish_request', limit: 10, windowSec: 3600, scope: 'user' })
  publishRequest(
    @Req() req: AuthenticatedRequest,
    @Param('templateId') templateId: string,
  ) {
    return this.templatesService.requestPublish(req.user.sub, templateId);
  }

  @Post(':templateId/archive')
  @UseGuards(JwtAccessGuard)
  @RateLimit({ name: 'template_archive', limit: 30, windowSec: 3600, scope: 'user' })
  archiveTemplate(
    @Req() req: AuthenticatedRequest,
    @Param('templateId') templateId: string,
  ) {
    return this.templatesService.archiveTemplate(req.user.sub, templateId);
  }

  @Post(':templateId/likes')
  @UseGuards(JwtAccessGuard)
  @RateLimit({ name: 'template_like', limit: 120, windowSec: 60, scope: 'user' })
  likeTemplate(
    @Req() req: AuthenticatedRequest,
    @Param('templateId') templateId: string,
  ) {
    return this.templatesService.likeTemplate(req.user.sub, templateId);
  }

  @Delete(':templateId/likes')
  @UseGuards(JwtAccessGuard)
  @RateLimit({ name: 'template_unlike', limit: 120, windowSec: 60, scope: 'user' })
  unlikeTemplate(
    @Req() req: AuthenticatedRequest,
    @Param('templateId') templateId: string,
  ) {
    return this.templatesService.unlikeTemplate(req.user.sub, templateId);
  }

  @Post(':templateId/copies')
  @RateLimit({ name: 'template_copy', limit: 10, windowSec: 60, scope: 'ip_template' })
  @HttpCode(HttpStatus.CREATED)
  copyTemplateCode(
    @Param('templateId') templateId: string,
    @Req() req: Request,
  ) {
    return this.templatesService.registerCopyEvent({
      templateId,
      userAgent: req.headers['user-agent'],
      ip: req.ip,
    });
  }

  private extractOptionalUserId(req: Request): string | undefined {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      return undefined;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      return undefined;
    }

    try {
      const payload = this.jwtService.verify<JwtAccessPayload>(token, {
        secret: this.configService.getOrThrow<string>('AUTH_ACCESS_TOKEN_SECRET'),
      });
      return payload.sub;
    } catch {
      return undefined;
    }
  }
}
