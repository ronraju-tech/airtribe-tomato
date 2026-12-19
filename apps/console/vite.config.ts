import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// REST goes same-origin (proxied here, rewritten by vercel.json). Sockets go to VITE_API_ORIGIN when set, since Vercel rewrites don't carry WebSockets.
const api = process.env.API_URL ?? 'http://localhost:3000';
export default defineConfig({
  plugins: [react()],
  server: { port: 5175, proxy: { '/v1': api, '/rt': { target: api, ws: true } } },
});
