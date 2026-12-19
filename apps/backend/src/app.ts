import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { trace } from '@opentelemetry/api';
import type { NextFunction, Response } from 'express';
import { pinoHttp } from 'pino-http';
import { AppModule } from './app.module.js';
import { logger } from './modules/platform/logger.js';
import { attachRealtime } from './modules/realtime/realtime.js';
import type { PipelineRequest } from './modules/platform/platform.public.js';

export async function createApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error', 'warn'], bodyParser: true, rawBody: true });
  app.set('trust proxy', true);
  app.disable('x-powered-by');
  app.use((req: PipelineRequest, res: Response, next: NextFunction) => {
    req.traceId = trace.getActiveSpan()?.spanContext().traceId ?? randomUUID().replace(/-/g, '');
    res.setHeader('x-trace-id', req.traceId);
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('cross-origin-resource-policy', 'same-origin');
    next();
  });
  app.use(pinoHttp({ logger, customProps: (req) => ({ traceId: (req as PipelineRequest).traceId }), autoLogging: { ignore: (req) => req.url === '/v1/health' } }));
  app.enableShutdownHooks();
  await app.init();
  attachRealtime(app.getHttpServer());
  return app;
}
