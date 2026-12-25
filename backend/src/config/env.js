import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const env = process.env;

const nodeEnv = env.NODE_ENV || 'development';
const isProd = nodeEnv === 'production';
const isTest = nodeEnv === 'test';
const publicUrl =
  env.PUBLIC_URL ||
  (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : 'http://localhost:5173');

function parseCorsOrigins() {
  if (env.CORS_ORIGINS) {
    return env.CORS_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  const origins = [publicUrl];
  if (!isProd) {
    origins.push('http://localhost:5173', 'http://127.0.0.1:5173');
  }
  return [...new Set(origins)];
}

function parseTrustProxy() {
  if (env.TRUST_PROXY === undefined || env.TRUST_PROXY === '') return isProd ? 1 : false;
  if (env.TRUST_PROXY === 'true') return true;
  if (env.TRUST_PROXY === 'false') return false;
  const n = Number(env.TRUST_PROXY);
  return Number.isInteger(n) && n >= 0 ? n : env.TRUST_PROXY;
}

export const CONFIG = {
  nodeEnv,
  isProd,
  isTest,
  port: Number(env.PORT || 4000),
  publicUrl: publicUrl.replace(/\/+$/, ''),
  corsOrigins: parseCorsOrigins().map((o) => o.replace(/\/+$/, '')),
  trustProxy: parseTrustProxy(),

  // PostgreSQL
  databaseUrl: env.DATABASE_URL || '',
  dbPoolMax: Number(env.DB_POOL_MAX || 20),
  dbSsl:
    env.DB_SSL === 'true'
      ? { rejectUnauthorized: env.DB_SSL_REJECT_UNAUTHORIZED !== 'false' }
      : false,

  // File storage ('cloudinary' | 'local' | 's3')
  storageBackend: (
    env.STORAGE_BACKEND ||
    (env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET
      ? 'cloudinary'
      : 'local')
  ).toLowerCase(),
  storageDir:
    env.STORAGE_DIR ||
    env.RAILWAY_VOLUME_MOUNT_PATH ||
    path.resolve(__dirname, '..', '..', 'storage'),
  cloudinary: {
    cloudName: (env.CLOUDINARY_CLOUD_NAME || '').trim(),
    apiKey: (env.CLOUDINARY_API_KEY || '').trim(),
    apiSecret: (env.CLOUDINARY_API_SECRET || '').trim(),
    signedUrlTtlSec: Math.min(3600, Math.max(30, Number(env.CLOUDINARY_SIGNED_URL_TTL_SEC || 300))),
    uploadConcurrency: Math.min(10, Math.max(1, Number(env.CLOUDINARY_UPLOAD_CONCURRENCY || 4))),
    timeoutMs: Math.min(180000, Math.max(5000, Number(env.CLOUDINARY_TIMEOUT_MS || 60000))),
    maxRetries: Math.min(5, Math.max(0, Number(env.CLOUDINARY_MAX_RETRIES || 2))),
  },
  s3: {
    bucket: env.S3_BUCKET || '',
    region: env.S3_REGION || 'auto',
    endpoint: env.S3_ENDPOINT || '',
    accessKeyId: env.S3_ACCESS_KEY_ID || '',
    secretAccessKey: env.S3_SECRET_ACCESS_KEY || '',
    forcePathStyle: env.S3_FORCE_PATH_STYLE === 'true',
    prefix: (env.S3_PREFIX || '').replace(/^\/+|\/+$/g, ''),
  },

  // Security & Auth
  jwtSecret: env.JWT_SECRET || 'change-me-in-production-dev-only-key',
  dataKey: env.DATA_KEY || '0'.repeat(64),
  admin: {
    user: env.ADMIN_USER || 'hr',
    pass: env.ADMIN_PASS || 'admin123',
    passProvided: env.ADMIN_PASS !== undefined && env.ADMIN_PASS !== '',
  },
  auth: {
    ipLimit: Number(env.AUTH_IP_LIMIT || 200),
    verifyIpLimit: Number(env.AUTH_VERIFY_IP_LIMIT || 300),
    emailLimit: Number(env.AUTH_EMAIL_LIMIT || 6),
    adminIpLimit: Number(env.ADMIN_LOGIN_IP_LIMIT || 15),
    adminUserLimit: Number(env.ADMIN_LOGIN_USER_LIMIT || 10),
    otpResendMs: Number(env.OTP_RESEND_MS ?? 45000),
    otpTtlMs: 10 * 60e3,
    otpMaxAttempts: 5,
  },
  rateLimitStore: (env.RATE_LIMIT_STORE || 'postgres').toLowerCase(),

  // University metadata
  university: {
    name: 'DES Pune University, Pune',
    city: 'Pune',
    registrar: 'Registrar, DES Pune University',
    email: env.UNIV_EMAIL || 'recruitment2027-28@despu.edu.in',
  },

  // Email (SMTP)
  mail: {
    host: env.SMTP_HOST || '',
    port: Number(env.SMTP_PORT || 587),
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from:
      env.MAIL_FROM ||
      'DES Pune University Recruitment <recruitment2027-28@despu.edu.in>',
    replyTo: env.MAIL_REPLY_TO || '',
  },

  // Excel export options
  excel: {
    includeFullPan: env.EXCEL_INCLUDE_FULL_PAN === 'true',
    writeDisk: env.EXCEL_WRITE_DISK === 'true',
    delayMs: Number(env.EXCEL_DELAY_MS ?? 20000),
  },
};

export function validateEnv({ requireDatabase = true } = {}) {
  const errors = [];

  if (!/^[0-9a-fA-F]{64}$/.test(CONFIG.dataKey)) {
    errors.push('DATA_KEY must be exactly 64 hexadecimal characters (32 bytes).');
  }

  if (!['cloudinary', 'local', 's3'].includes(CONFIG.storageBackend)) {
    errors.push(
      `STORAGE_BACKEND must be "cloudinary", "local", or "s3" (got "${CONFIG.storageBackend}").`
    );
  }

  if (CONFIG.storageBackend === 'cloudinary') {
    if (!CONFIG.cloudinary.cloudName) {
      errors.push('CLOUDINARY_CLOUD_NAME is required when STORAGE_BACKEND=cloudinary.');
    }
    if (!CONFIG.cloudinary.apiKey) {
      errors.push('CLOUDINARY_API_KEY is required when STORAGE_BACKEND=cloudinary.');
    }
    if (!CONFIG.cloudinary.apiSecret) {
      errors.push('CLOUDINARY_API_SECRET is required when STORAGE_BACKEND=cloudinary.');
    }
  }

  if (CONFIG.storageBackend === 's3' && !CONFIG.s3.bucket) {
    errors.push('S3_BUCKET is required when STORAGE_BACKEND=s3.');
  }

  if (!['postgres', 'memory'].includes(CONFIG.rateLimitStore)) {
    errors.push(`RATE_LIMIT_STORE must be "postgres" or "memory" (got "${CONFIG.rateLimitStore}").`);
  }

  if (requireDatabase && !CONFIG.databaseUrl) {
    errors.push('DATABASE_URL is required (e.g. postgresql://user:pass@host:5432/dbname).');
  }

  if (CONFIG.isProd) {
    if (
      !env.JWT_SECRET ||
      CONFIG.jwtSecret === 'change-me-in-production' ||
      CONFIG.jwtSecret === 'change-me-in-production-dev-only-key' ||
      CONFIG.jwtSecret.length < 32
    ) {
      errors.push('In production, JWT_SECRET must be set to a strong secret (>= 32 characters).');
    }
    if (!env.DATA_KEY || /^0+$/.test(CONFIG.dataKey)) {
      errors.push('In production, DATA_KEY must be set to a non-zero 64-hex-char random key.');
    }
    if (CONFIG.admin.passProvided && CONFIG.admin.pass === 'admin123') {
      errors.push('In production, ADMIN_PASS cannot be the default "admin123".');
    }
    if (!env.PUBLIC_URL && !env.RAILWAY_PUBLIC_DOMAIN) {
      console.warn('[config] PUBLIC_URL is not set; defaulting to http://localhost:5173');
    }
  }

  if (errors.length) {
    throw new Error(`Invalid environment configuration:\n  - ${errors.join('\n  - ')}`);
  }
}
