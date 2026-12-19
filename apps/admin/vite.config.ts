import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The API is reached on the same origin: Vite proxies /v1 locally, vercel.json rewrites it when deployed. No CORS needed.
export default defineConfig({
  plugins: [react()],
  server: { port: 5174, proxy: { '/v1': process.env.API_URL ?? 'http://localhost:3000' } },
});
