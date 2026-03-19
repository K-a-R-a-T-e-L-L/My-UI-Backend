export type RateLimitScope = 'ip' | 'user' | 'ip_user' | 'ip_template';

export type RateLimitOptions = {
  limit: number;
  windowSec: number;
  scope?: RateLimitScope;
  name?: string;
};
