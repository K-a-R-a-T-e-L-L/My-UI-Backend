import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { UserEntity } from '../../auth/entities/user.entity';
import { CategoryEntity } from './category.entity';
import { LikeEntity } from './like.entity';
import { TemplateCopyEventEntity } from './template-copy-event.entity';
import { TemplateStatus } from './template-status.enum';

@Entity('templates')
export class TemplateEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 255 })
  name!: string;

  @ManyToOne(() => CategoryEntity, (category) => category.templates, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'categoryId' })
  category!: CategoryEntity;

  @Index()
  @Column({ type: 'uuid' })
  categoryId!: string;

  @Column({ type: 'text' })
  description!: string;

  @Column({ type: 'text', array: true, default: '{}' })
  tags!: string[];

  @Column({ type: 'varchar', length: 1024, nullable: true })
  preview!: string | null;

  @Column({ type: 'text' })
  code!: string;

  @ManyToOne(() => UserEntity, (user) => user.templates, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'userId' })
  author!: UserEntity;

  @Index()
  @Column({ type: 'uuid' })
  userId!: string;

  @Column({
    type: 'enum',
    enum: TemplateStatus,
    default: TemplateStatus.PENDING,
  })
  status!: TemplateStatus;

  @Column({ type: 'text', nullable: true })
  message!: string | null;

  @Column({ type: 'integer', default: 0 })
  likesCount!: number;

  @Column({ type: 'integer', default: 0 })
  copiesCount!: number;

  @Column({ type: 'boolean', default: false })
  showInShowcase!: boolean;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;

  @OneToMany(() => LikeEntity, (like) => like.template)
  likes!: LikeEntity[];

  @OneToMany(() => TemplateCopyEventEntity, (event) => event.template)
  copyEvents!: TemplateCopyEventEntity[];
}
