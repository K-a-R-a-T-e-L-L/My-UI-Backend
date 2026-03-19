export type JwtAccessPayload = {
  sub: string;
  telegramId: string;
};

export type AuthUserResponse = {
  id: string;
  username: string | null;
  firstname: string | null;
  lastname: string | null;
  description: string | null;
  avatarUrl: string | null;
  createdAt: Date;
};
