import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import * as contracts from '@paysplit/contracts';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { z } from 'zod';
import { AppModule } from './app.module';
import { proxyClientIp } from './common/proxy-client-ip';
import { Env } from './config/env';

/** Shared by main.ts and the e2e tests so both run the exact same app. */
export async function createApp(env: Env): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(env), { rawBody: true, bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.set('trust proxy', 1); // behind one proxy (Render / the web host); only the last hop is trusted
  app.use(proxyClientIp(env.PROXY_SECRET));
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({ origin: env.WEB_ORIGIN, credentials: true });
  app.enableShutdownHooks();

  const doc = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('PaySplit API')
      .setDescription('Salary splitting API. Money is integer kobo. Mutations need the header `X-Requested-With: paysplit`; sessions use the httpOnly `ps_session` cookie.')
      .setVersion('1.0')
      .addCookieAuth('ps_session')
      .build(),
  );
  // Request schemas come straight from the shared zod contract, so docs and validation cannot drift.
  doc.components ??= {};
  doc.components.schemas ??= {};
  for (const [name, value] of Object.entries(contracts)) {
    if (name.endsWith('Schema') && value instanceof z.ZodType) {
      try {
        doc.components.schemas[name.replace(/Schema$/, '')] = z.toJSONSchema(value, { io: 'input', unrepresentable: 'any' }) as never;
      } catch {
        /* schemas with transforms that JSON Schema cannot express are skipped */
      }
    }
  }
  SwaggerModule.setup('docs', app, doc, { jsonDocumentUrl: 'docs/openapi.json' });
  return app;
}
