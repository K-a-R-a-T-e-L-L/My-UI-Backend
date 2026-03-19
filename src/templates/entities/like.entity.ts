import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { UserEntity } from '../../auth/entities/user.entity';
import { TemplateEntity } from './template.entity';

@Entity('likes')
@Index(['userId', 'templateId'], { unique: true })
export class LikeEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => UserEntity, (user) => user.likes, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'userId' })
  user!: UserEntity;

  @Index()
  @Column({ type: 'uuid' })
  userId!: string;

  @ManyToOne(() => TemplateEntity, (template) => template.likes, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'templateId' })
  template!: TemplateEntity;

  @Index()
  @Column({ type: 'uuid' })
  templateId!: string;

  @CreateDateColumn()
  createdAt!: Date;
}
