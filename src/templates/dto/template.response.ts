import { TemplateStatus } from '../entities/template-status.enum';

class TemplateAuthorResponseDto {
  id!: string;

  username!: string | null;

  firstname!: string | null;

  lastname!: string | null;

  avatarUrl!: string | null;
}

class TemplateCategoryResponseDto {
  id!: string;

  nameRu!: string;

  nameEn!: string;
}

export class TemplateResponseDto {
  id!: string;

  name!: string;

  description!: string;

  tags!: string[];

  preview!: string | null;

  code!: string;

  status!: TemplateStatus;

  message!: string | null;

  likesCount!: number;

  copiesCount!: number;

  showInShowcase!: boolean;

  createdAt!: Date;

  author!: TemplateAuthorResponseDto;

  category!: TemplateCategoryResponseDto;

  isLiked!: boolean;
}

export class TemplateListResponseDto {
  items!: TemplateResponseDto[];

  total!: number;

  page!: number;

  limit!: number;
}

export class CategoryResponseDto {
  id!: string;

  nameRu!: string;

  nameEn!: string;
}
