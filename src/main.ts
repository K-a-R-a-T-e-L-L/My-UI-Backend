import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { join } from 'node:path';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);
  const allowedOriginsRaw = configService.get<string>(
    'CORS_ORIGIN',
    'http://localhost:3000',
  );
  const allowedOrigins = allowedOriginsRaw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const helmetEnabled = configService.get<boolean>('SECURITY_HELMET_ENABLED', true);
  const cspEnabled = configService.get<boolean>('SECURITY_CSP_ENABLED', true);

  if (helmetEnabled) {
    app.use(
      helmet({
        referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
        crossOriginResourcePolicy: { policy: 'cross-origin' },
        contentSecurityPolicy: cspEnabled
          ? {
              useDefaults: true,
              directives: {
                defaultSrc: ["'self'"],
                baseUri: ["'self'"],
                objectSrc: ["'none'"],
                frameAncestors: ["'none'"],
                formAction: ["'self'"],
                scriptSrc: ["'self'", "'unsafe-inline'"],
                styleSrc: ["'self'", "'unsafe-inline'"],
                imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
                fontSrc: ["'self'", 'data:', 'https:'],
                connectSrc: [
                  "'self'",
                  ...allowedOrigins,
                  'https://api.telegram.org',
                ],
              },
            }
          : false,
      }),
    );
  }

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.setGlobalPrefix(configService.get<string>('API_PREFIX', 'api'));
  app.enableCors({
    origin: allowedOrigins.length > 0 ? allowedOrigins : false,
    credentials: true,
  });
  app.use(cookieParser());
  app.use('/uploads', express.static(join(process.cwd(), 'uploads')));

  if (configService.get<boolean>('SWAGGER_ENABLED', true)) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('My UI Backend API')
      .setDescription('API documentation for My UI backend')
      .setVersion('1.0.0')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig, {
      operationIdFactory: (_, methodKey) => methodKey,
    });
    SwaggerModule.setup(
      configService.get<string>('SWAGGER_PATH', 'api-docs'),
      app,
      document,
    );
  }

  const port = configService.get<number>('PORT', 3000);
  await app.listen(port);
}
void bootstrap();
