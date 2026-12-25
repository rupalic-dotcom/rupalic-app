import { v2 as cloudinary } from 'cloudinary';

let configuredSignature = null;

function readCloudinaryEnv() {
  return {
    cloudName: (process.env.CLOUDINARY_CLOUD_NAME || '').trim(),
    apiKey: (process.env.CLOUDINARY_API_KEY || '').trim(),
    apiSecret: (process.env.CLOUDINARY_API_SECRET || '').trim(),
  };
}

export function isCloudinaryConfigured() {
  const { cloudName, apiKey, apiSecret } = readCloudinaryEnv();
  return Boolean(cloudName && apiKey && apiSecret);
}

/**
 * Configure the official Cloudinary v2 SDK using process.env credentials.
 * Safe to call multiple times; reconfigures only when env values change
 * (ensures env vars are always read after dotenv/--env-file loading).
 */
export function configureCloudinary({ required = false } = {}) {
  const { cloudName, apiKey, apiSecret } = readCloudinaryEnv();
  if (!cloudName || !apiKey || !apiSecret) {
    if (required) {
      const missing = [];
      if (!cloudName) missing.push('CLOUDINARY_CLOUD_NAME');
      if (!apiKey) missing.push('CLOUDINARY_API_KEY');
      if (!apiSecret) missing.push('CLOUDINARY_API_SECRET');
      throw new Error(
        `Missing required Cloudinary environment variable(s): ${missing.join(', ')}`
      );
    }
    return null;
  }

  const signature = `${cloudName}:${apiKey}:${apiSecret.length}`;
  if (configuredSignature !== signature) {
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME.trim(),
      api_key: process.env.CLOUDINARY_API_KEY.trim(),
      api_secret: process.env.CLOUDINARY_API_SECRET.trim(),
      secure: true,
    });
    configuredSignature = signature;
  }

  return cloudinary;
}

export function getCloudinary() {
  return configureCloudinary({ required: true });
}

export function resetCloudinaryConfigForTest() {
  configuredSignature = null;
}

export { cloudinary };
