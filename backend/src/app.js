import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG } from './config/env.js';
import { CATEGORIES, POSTS, RELIGIONS, allSchools } from './config/catalog.js';
import { getOne } from './db/pool.js';
import { getConfig, publicForm } from './services/formConfig.service.js';
import authRoutes from './routes/auth.routes.js';
import candidateRoutes from './routes/candidate.routes.js';
import adminRoutes from './routes/admin.routes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp() {
  const app = express();
  app.set('trust proxy', CONFIG.trustProxy);

  // Security headers (CSP allows inline styles used by React components and blob URLs for downloads/previews)
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'"],
          fontSrc: ["'self'", 'data:'],
          objectSrc: ["'self'", 'blob:'],
          frameSrc: ["'self'", 'blob:'],
          baseUri: ["'self'"],
          formAction: ["'self'"],
        },
      },
      crossOriginEmbedderPolicy: false,
      referrerPolicy: { policy: 'no-referrer' },
    })
  );

  // Restrict CORS strictly to configured origins (same-origin requests without Origin header always pass)
  app.use(
    cors({
      origin(origin, cb) {
        if (!origin) return cb(null, true);
        if (CONFIG.corsOrigins.includes(origin.replace(/\/+$/, ''))) {
          return cb(null, true);
        }
        return cb(null, false);
      },
      credentials: false,
    })
  );

  app.use(express.json({ limit: '1mb' }));

  // ---------- Healthcheck & public catalog ----------
  app.get('/api/health', async (_req, res) => {
    try {
      await getOne('SELECT 1 AS ok');
      return res.json({ status: 'ok', version: '2.0.0', db: 'postgres' });
    } catch (err) {
      console.error('[health] database check failed:', err.message);
      return res.status(503).json({ status: 'error', db: 'unavailable' });
    }
  });

  app.get('/api/catalog', async (_req, res, next) => {
    try {
      const cfg = await getConfig();
      return res.json({
        schools: allSchools(cfg.depts),
        posts: POSTS,
        religions: RELIGIONS,
        categories: CATEGORIES,
        form: publicForm(cfg),
        university: CONFIG.university.name,
        contactEmail: CONFIG.university.email,
        devQuickLogin: !CONFIG.isProd && !CONFIG.mail.host,
      });
    } catch (err) {
      return next(err);
    }
  });

  // ---------- Domain routes ----------
  app.use('/api', authRoutes);
  app.use('/api', candidateRoutes);
  app.use('/api/admin', adminRoutes);

  // Unknown API route -> JSON 404
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  // Serve built React SPA in production
  const dist = path.resolve(__dirname, '..', '..', 'frontend', 'dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  // Central error handler
  app.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status || (err.code === 'LIMIT_FILE_SIZE' || err.code === 'LIMIT_UNEXPECTED_FILE' ? 400 : 500);
    if (status >= 500) console.error('[error]', err);

    const msg =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'A file is larger than 5 MB'
        : err.code === 'LIMIT_UNEXPECTED_FILE'
          ? `Unexpected file field: ${err.field}`
          : status >= 500 && CONFIG.isProd
            ? 'Internal server error'
            : err.message || 'Server error';

    const payload = {
      error: msg,
      errors: Array.isArray(err.errors) ? err.errors : [msg],
    };
    if (Array.isArray(err.errorSteps)) payload.errorSteps = err.errorSteps;
    return res.status(status).json(payload);
  });

  return app;
}
