import * as Joi from 'joi';

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  PORT: Joi.number().default(3000),
  API_PREFIX: Joi.string().default('api'),
  CORS_ORIGIN: Joi.string().default('http://localhost:3000'),
  SWAGGER_ENABLED: Joi.boolean().default(true),
  SWAGGER_PATH: Joi.string().default('api-docs'),
  SECURITY_HELMET_ENABLED: Joi.boolean().default(true),
  SECURITY_CSP_ENABLED: Joi.boolean().default(true),

  AUTH_ACCESS_TOKEN_SECRET: Joi.string().required(),
  AUTH_ACCESS_TOKEN_TTL_SEC: Joi.number().default(240),
  AUTH_REFRESH_TOKEN_TTL_DAYS: Joi.number().default(7),
  AUTH_REFRESH_TOKEN_HASH_SECRET: Joi.string().required(),
  AUTH_LOGIN_CODE_HASH_SECRET: Joi.string().required(),
  AUTH_TELEGRAM_BOT_USERNAME: Joi.string().required(),
  AUTH_TELEGRAM_BOT_CONFIRM_SECRET: Joi.string().required(),
  AUTH_TELEGRAM_BOT_TOKEN: Joi.string().allow('').optional(),
  AUTH_TELEGRAM_ADMIN_CHAT_ID: Joi.string().allow('').optional(),
  AUTH_TELEGRAM_POLLING_ENABLED: Joi.boolean().default(false),
  AUTH_TELEGRAM_POLLING_INTERVAL_MS: Joi.number().default(2000),
  AUTH_TELEGRAM_CHALLENGE_TTL_MIN: Joi.number().default(5),
  AUTH_USERNAME_CODE_RESEND_COOLDOWN_SEC: Joi.number().default(60),
  AUTH_LOGIN_CODE_MAX_ATTEMPTS: Joi.number().default(5),
  AUTH_USERNAME_COMPLETE_COOLDOWN_SEC: Joi.number().default(2),
  AUTH_TELEGRAM_COMPLETE_COOLDOWN_SEC: Joi.number().default(2),

  TEMPLATES_PENDING_LIMIT: Joi.number().default(3),
  TEMPLATES_COPY_COOLDOWN_SEC: Joi.number().default(5),

  DB_HOST: Joi.string().required(),
  DB_PORT: Joi.number().default(5432),
  DB_USERNAME: Joi.string().required(),
  DB_PASSWORD: Joi.string().required(),
  DB_NAME: Joi.string().required(),
  DB_SYNCHRONIZE: Joi.boolean().default(false),
  DB_LOGGING: Joi.boolean().default(false),
  DB_SSL: Joi.boolean().default(false),
}).unknown(true);
