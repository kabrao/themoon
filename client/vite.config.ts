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
    // Libraries go in their own files, which barely change between releases, so browsers and the
    // desktop app keep them cached and only download TheMoon's own code after an update.
    rolldownOptions: {
      output: {
        advancedChunks: {
          groups: [
            // only the living themes need it, so only they load it
            { name: 'three', test: /node_modules[\\/]three[\\/]/, priority: 2 },
            { name: 'livekit', test: /node_modules[\/](livekit-client|@livekit)[\/]/, priority: 2 },
            { name: 'vendor', test: /node_modules[\/]/, priority: 1 },
          ],
        },
      },
    },
  },
});
