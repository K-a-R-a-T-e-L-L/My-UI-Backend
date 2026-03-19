import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateTemplateDto {
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  name!: string;

  @IsUUID()
  categoryId!: string;

  @IsString()
  @MaxLength(3000)
  description!: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(50, { each: true })
  tags!: string[];

  @IsOptional()
  @IsString()
  @MaxLength(1024)
  preview!: string | null;

  @IsString()
  @MaxLength(250000)
  code!: string;
}
