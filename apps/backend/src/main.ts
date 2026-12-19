import './modules/platform/telemetry.js';
import { config } from './config.js';
import { logger } from './modules/platform/logger.js';

// One image, two modes (LLD 2): MODE=api serves HTTP, MODE=worker relays the outbox and runs jobs.
if (process.env.MODE === 'worker') {
  await import('./app.module.js'); // registers every module's event subscribers
  const { startWorker } = await import('./modules/platform/jobs.js');
  const worker = startWorker();
  logger.info('worker started');
  for (const sig of ['SIGTERM', 'SIGINT'] as const) process.once(sig, () => void worker.stop().then(() => process.exit(0)));
} else {
  const { createApp } = await import('./app.js');
  const app = await createApp();
  await app.listen(config().PORT);
  logger.info({ port: config().PORT }, 'api listening');
}
