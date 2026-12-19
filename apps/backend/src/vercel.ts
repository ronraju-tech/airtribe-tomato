import './modules/platform/telemetry.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from './app.js';

// Vercel Function entry: one Nest app per instance, reused across requests (Fluid compute).
let handler: Promise<(req: IncomingMessage, res: ServerResponse) => void> | undefined;

export default async function (req: IncomingMessage, res: ServerResponse) {
  handler ??= createApp().then((app) => app.getHttpAdapter().getInstance());
  (await handler)(req, res);
}
