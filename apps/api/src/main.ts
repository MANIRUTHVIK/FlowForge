import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import 'reflect-metadata';

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(__dirname, '../../../.env') });
config();
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { createLogger } from '@flowforge/shared';
import { AllExceptionsFilter } from './common/http-exception.filter.js';
import { AppModule } from './app.module.js';

const logger = createLogger('flowforge-api');

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    rawBody: true,
    cors: {
      origin: process.env.WEB_URL ?? 'http://localhost:3000',
      credentials: true,
    },
  });
  app.useGlobalFilters(new AllExceptionsFilter());

  const swaggerConfig = new DocumentBuilder()
    .setTitle('FlowForge Workflow Automation Platform API')
    .setDescription('Multi-tenant workflow engine REST API with RLS isolation')
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);

  const port = Number(process.env.API_PORT ?? 3001);
  await app.listen(port);
  logger.info({ port }, `FlowForge API listening on http://localhost:${port} (Docs: /api/docs)`);
}

bootstrap().catch((err) => {
  logger.error({ err }, 'API bootstrap failed');
  process.exit(1);
});
