import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { ensureSeedData } from '../db/seed.ts';
import { authRouter } from './routes/auth.ts';
import { portalRouter } from './routes/portal.ts';
import { testingLabRouter } from './routes/testingLab.ts';
import { paymentsRouter } from './routes/payments.ts';
import { adminRouter } from './routes/admin.ts';
import { sdkRouter } from './routes/sdk.ts';
import { opsRouter } from './routes/docsAndSupport.ts';
import { demoVerificationRouter } from './routes/demoVerification.ts';
import { validateBiometricSecurityConfig } from './services/crypto.ts';

/**
 * Builds the Express API application without binding a port or Vite dev middleware,
 * allowing reuse across both local Node server (`server.ts`) and Netlify Functions.
 */
export function createApiApp(): express.Express {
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

  return app;
}
