import './modules/platform/telemetry.js';
import { createApp } from './app.js';

// Vercel Function entry (Fluid compute): one Nest app per instance. Exporting the http server, not a handler,
// lets the same function accept WebSocket upgrades for /rt (Vercel Functions WebSockets).
const app = await createApp();
export default app.getHttpServer();
