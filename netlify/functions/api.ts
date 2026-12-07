import serverless from 'serverless-http';
import { createApiApp } from '../../src/server/app.ts';

let cachedHandler: ReturnType<typeof serverless> | null = null;

/**
 * Netlify Functions entrypoint wrapping the Express API.
 * Normalizes `/.netlify/functions/api/*` paths back to `/api/*` so all Express
 * route mounts match regardless of Netlify redirect forwarding mode.
 */
export const handler = async (event: Record<string, any>, context: Record<string, any>) => {
  if (!cachedHandler) {
    const app = createApiApp();
    cachedHandler = serverless(app);
  }

  const normalizedEvent = { ...event };
  if (typeof normalizedEvent.path === 'string' && normalizedEvent.path.startsWith('/.netlify/functions/api')) {
    const suffix = normalizedEvent.path.slice('/.netlify/functions/api'.length);
    normalizedEvent.path = `/api${suffix.startsWith('/') || suffix === '' ? suffix : `/${suffix}`}`;
  }

  return cachedHandler(normalizedEvent, context);
};
