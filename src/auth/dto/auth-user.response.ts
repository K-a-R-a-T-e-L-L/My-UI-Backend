
export class AuthUserResponseDto {
  id!: string;

  username!: string | null;

  firstname!: string | null;

  lastname!: string | null;

  description!: string | null;

  avatarUrl!: string | null;

  createdAt!: Date;
}
