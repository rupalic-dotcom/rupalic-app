import { CONFIG, validateEnv } from './config/env.js';
import { closePool, initPool } from './db/pool.js';
import { migrate } from './db/migrate.js';
import { seedAdmin } from './middleware/auth.js';
import { pruneExpiredRateLimits } from './middleware/rateLimit.js';
import { cleanupTempDir, initStorage, processCleanupQueue } from './services/storage.service.js';
import { initMailer } from './services/notify.service.js';
import { flushMasterExcel } from './services/excel.service.js';
import { createApp } from './app.js';

let server = null;
let maintenanceTimer = null;
let shuttingDown = false;

async function shutdown(signal, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] received ${signal}; shutting down gracefully...`);

  if (maintenanceTimer) clearInterval(maintenanceTimer);

  if (server) {
    await new Promise((resolve) => {
      server.close(() => resolve());
      setTimeout(resolve, 10000).unref();
    });
  }
  await flushMasterExcel().catch((err) => console.error('[excel] flush failed:', err));
  await closePool().catch((err) => console.error('[db] close failed:', err));
  process.exit(exitCode);
}

async function start() {
  validateEnv({ requireDatabase: true });
  initPool();
  await initStorage();
  initMailer();
  await migrate();
  await seedAdmin();
  await cleanupTempDir();
  await processCleanupQueue().catch((err) =>
    console.warn('[storage] cleanup queue run failed:', err.message)
  );
  await pruneExpiredRateLimits();

  if (CONFIG.isProd && CONFIG.storageBackend === 'local') {
    console.warn(
      '[storage] WARNING: running in production with STORAGE_BACKEND=local. Configure Cloudinary (STORAGE_BACKEND=cloudinary) or attach a persistent volume.'
    );
  }

  // Periodic housekeeping (temp upload dir + deferred asset deletions + expired rate-limit entries)
  maintenanceTimer = setInterval(() => {
    cleanupTempDir().catch(() => {});
    processCleanupQueue().catch(() => {});
    pruneExpiredRateLimits().catch(() => {});
  }, 30 * 60 * 1000);
  maintenanceTimer.unref();

  const app = createApp();
  server = app.listen(CONFIG.port, '0.0.0.0', () => {
    console.log(
      `DES recruitment API v2 on 0.0.0.0:${CONFIG.port} (env=${CONFIG.nodeEnv}, storage=${CONFIG.storageBackend})`
    );
  });

  process.on('SIGTERM', () => shutdown('SIGTERM', 0));
  process.on('SIGINT', () => shutdown('SIGINT', 0));
  process.on('unhandledRejection', (err) => {
    console.error('[unhandledRejection]', err);
  });
  process.on('uncaughtException', (err) => {
    console.error('[uncaughtException]', err);
    shutdown('uncaughtException', 1);
  });
}

start().catch((err) => {
  console.error('[startup failed]', err.message || err);
  process.exit(1);
});
