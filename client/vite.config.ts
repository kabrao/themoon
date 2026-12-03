import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// In development, Vite serves the app on :5173 and forwards API/socket/file/voice traffic.
const backend = process.env.THEMOON_BACKEND || 'http://localhost:3000';
const livekit = process.env.THEMOON_LIVEKIT || 'http://localhost:7880';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': backend,
      '/files': backend,
      '/socket.io': { target: backend, ws: true },
      '/rtc': { target: livekit, ws: true },
    },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
  },
});
