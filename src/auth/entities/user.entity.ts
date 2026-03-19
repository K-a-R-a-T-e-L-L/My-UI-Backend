import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { RefreshTokenEntity } from './refresh-token.entity';
import { LikeEntity } from '../../templates/entities/like.entity';
import { TemplateEntity } from '../../templates/entities/template.entity';

@Entity('users')
export class UserEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 32 })
  telegramId!: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  username!: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  firstname!: string | null;

  @Column({ type: 'boolean', default: false })
  firstnameEditedManually!: boolean;

  @Column({ type: 'varchar', length: 255, nullable: true })
  lastname!: string | null;

  @Column({ type: 'boolean', default: false })
  lastnameEditedManually!: boolean;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'boolean', default: false })
  descriptionEditedManually!: boolean;

  @Column({ type: 'varchar', length: 1024, nullable: true })
  avatarUrl!: string | null;

  @Column({ type: 'boolean', default: false })
  avatarEditedManually!: boolean;

  @CreateDateColumn()
  createdAt!: Date;

  @OneToMany(() => RefreshTokenEntity, (refreshToken) => refreshToken.user)
  refreshTokens!: RefreshTokenEntity[];

  @OneToMany(() => TemplateEntity, (template) => template.author)
  templates!: TemplateEntity[];

  @OneToMany(() => LikeEntity, (like) => like.user)
  likes!: LikeEntity[];
}
