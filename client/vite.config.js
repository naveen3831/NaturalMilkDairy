import { defineConfig, createLogger } from 'vite';
import react from '@vitejs/plugin-react';

const TRANSIENT_WS_ERROR_CODES = new Set(['ECONNABORTED', 'ECONNRESET', 'EPIPE']);
let lastBackendOfflineWarnAt = 0;

// Suppress noisy Vite proxy stack traces during client disconnects or backend restarts
const logger = createLogger();
const originalLoggerError = logger.error.bind(logger);
logger.error = (msg, options) => {
  const errCode = options?.error?.code;
  if (typeof msg === 'string') {
    if (
      TRANSIENT_WS_ERROR_CODES.has(errCode) &&
      (msg.includes('ws proxy socket error') || msg.includes('ws proxy error'))
    ) {
      return;
    }
    if (
      errCode === 'ECONNREFUSED' &&
      (msg.includes('http proxy error') || msg.includes('ws proxy error') || msg.includes('ws proxy socket error'))
    ) {
      const now = Date.now();
      if (now - lastBackendOfflineWarnAt > 10000) {
        lastBackendOfflineWarnAt = now;
        logger.warn('[vite-proxy] Backend on 127.0.0.1:5000 is offline or restarting — waiting for port 5000...', {
          timestamp: true,
        });
      }
      return;
    }
  }
  originalLoggerError(msg, options);
};

// https://vitejs.dev/config/
export default defineConfig({
  customLogger: logger,
  plugins: [
    react({
      babel: {
        // Avoid "[BABEL] Note: ... exceeds the max of 500KB" for large page components
        compact: false,
      },
    }),
  ],
  server: {
    host: '0.0.0.0',
    port: 3000,
    cors: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
        secure: false,
        configure: (proxy) => {
          proxy.on('error', (err, req, res) => {
            if (res && res.writeHead && !res.headersSent) {
              res.writeHead(503, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({
                success: false,
                message: 'Local backend server is offline on port 5000. Start it with npm start.',
              }));
            }
          });
        },
      },
      '/uploads': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
        secure: false,
      },
      '/ws': {
        target: 'ws://127.0.0.1:5000',
        ws: true,
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('error', (err) => {
            if (
              err.code === 'ECONNABORTED' ||
              err.code === 'ECONNRESET' ||
              err.code === 'EPIPE' ||
              err.code === 'ECONNREFUSED'
            ) {
              return;
            }
            console.warn('[vite-proxy-ws]', err.message);
          });
        },
      },
    },
  },
});
