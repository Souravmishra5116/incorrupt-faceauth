import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import helmet from 'helmet';
import cors from 'cors';
import { ensureSeedData } from './src/db/seed.ts';
import { authRouter } from './src/server/routes/auth.ts';
import { portalRouter } from './src/server/routes/portal.ts';
import { testingLabRouter } from './src/server/routes/testingLab.ts';
import { paymentsRouter } from './src/server/routes/payments.ts';
import { adminRouter } from './src/server/routes/admin.ts';
import { sdkRouter } from './src/server/routes/sdk.ts';
import { opsRouter } from './src/server/routes/docsAndSupport.ts';
import { demoVerificationRouter } from './src/server/routes/demoVerification.ts';
import { validateBiometricSecurityConfig } from './src/server/services/crypto.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  validateBiometricSecurityConfig();
  const app = express();
  app.set('trust proxy', true);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    })
  );
  app.use(cors({ origin: true, credentials: true }));
  app.use(['/api/demo-verification', '/api/v1/demo-verification'], express.json({ limit: '64kb' }));
  app.use(express.json({ limit: '5mb' }));

  // Lazy seed initialization on incoming API traffic (avoids eager DB startup probes)
  app.use('/api', async (_req, _res, next) => {
    await ensureSeedData();
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'incorrupt-faceauth-platform' });
  });

  app.use(
    [
      '/api/v1/sdk',
      '/api/portal',
      '/api/v1/portal',
      '/api/admin',
      '/api/v1/admin',
      '/api/demo-verification',
      '/api/v1/demo-verification',
    ],
    (_req, res, next) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      next();
    }
  );

  app.use('/api/auth', authRouter);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/portal/testing-lab', testingLabRouter);
  app.use('/api/portal', portalRouter);
  app.use('/api/v1/portal', portalRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/v1/admin', adminRouter);
  app.use('/api/v1/sdk', sdkRouter);
  app.use('/api/demo-verification', demoVerificationRouter);
  app.use('/api/v1/demo-verification', demoVerificationRouter);
  app.use('/api', paymentsRouter);
  app.use('/api/v1', paymentsRouter);
  app.use('/api', opsRouter);
  app.use('/api/v1', opsRouter);

  app.use('/api', (err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({
        verified: false,
        status: 'payload_too_large',
        errorCode: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds the maximum allowed size for this endpoint.',
      });
    }
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({
        verified: false,
        status: 'invalid_json',
        errorCode: 'INVALID_JSON_PAYLOAD',
        message: 'Malformed JSON request body.',
      });
    }
    next(err);
  });

  const faceApiModelDir = path.resolve(process.cwd(), 'node_modules/@vladmandic/face-api/model');
  if (fs.existsSync(faceApiModelDir)) {
    app.use('/models/faceapi', express.static(faceApiModelDir, { maxAge: '7d' }));
  }

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`INCORRUPT FaceAuth server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
