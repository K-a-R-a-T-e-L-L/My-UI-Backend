import { TemplateEntity } from '../entities/template.entity';

export const mapTemplateResponse = (template: TemplateEntity, isLiked: boolean) => {
  return {
    id: template.id,
    name: template.name,
    description: template.description,
    tags: template.tags,
    preview: template.preview,
    code: template.code,
    status: template.status,
    message: template.message,
    likesCount: template.likesCount,
    copiesCount: template.copiesCount,
    showInShowcase: template.showInShowcase,
    createdAt: template.createdAt,
    author: {
      id: template.author.id,
      username: template.author.username,
      firstname: template.author.firstname,
      lastname: template.author.lastname,
      avatarUrl: template.author.avatarUrl,
    },
    category: {
      id: template.category.id,
      nameRu: template.category.nameRu,
      nameEn: template.category.nameEn,
    },
    isLiked,
  };
};
