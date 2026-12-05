import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    open: true,
    proxy: {
      '/socket.io': {
        target: 'http://localhost:8000',
        ws: true,
        changeOrigin: true,
      },
      '/health': 'http://localhost:8000',
      '/v1': 'http://localhost:8000',
      '/proctoring': 'http://localhost:8000',
      '/calibrate': 'http://localhost:8000',
      '/start': 'http://localhost:8000',
      '/reset_calibration': 'http://localhost:8000',
      '/calibration': 'http://localhost:8000',
      '/sample-audio': 'http://localhost:8000',
      '/snapshots': 'http://localhost:8000',
      '/voice-api': {
        target: 'http://localhost:10000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/voice-api/, ''),
      },
    },
  },
});
