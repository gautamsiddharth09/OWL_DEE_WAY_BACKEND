const dotenv = require('dotenv');

dotenv.config();

const nodeEnv = process.env.NODE_ENV || 'development';
const clientOrigins = (process.env.CLIENT_ORIGINS || process.env.CLIENT_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
const authCookieSecure = nodeEnv === 'production' || process.env.AUTH_COOKIE_SECURE === 'true';
const authCookieSameSite = process.env.AUTH_COOKIE_SAME_SITE || (nodeEnv === 'production' ? 'none' : 'lax');
const env = {
  port: process.env.PORT || 5000,
  nodeEnv,
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/owl_dee_way',
  jwtSecret: process.env.JWT_SECRET || (nodeEnv === 'production' ? '' : 'owl_dee_way_dev_jwt_secret'),
  clientOrigins,
  frontendUrl: process.env.FRONTEND_URL || clientOrigins[0],
  authCookieName: process.env.AUTH_COOKIE_NAME || 'odw_session',
  authCookieSecure,
  authCookieSameSite,
  sessionExpiresIn: process.env.SESSION_EXPIRES_IN || '8h',
  rememberedSessionExpiresIn: process.env.REMEMBERED_SESSION_EXPIRES_IN || '30d',
  adminPasswordResetTtlMinutes: Number(process.env.ADMIN_PASSWORD_RESET_TTL_MINUTES || 15),
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  adminEmail: process.env.ADMIN_EMAIL || 'admin@owldeeway.com',
  supportEmail: process.env.SUPPORT_EMAIL || process.env.ADMIN_EMAIL || 'hello@owldeeway.com',
  smtp: {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
  razorpay: {
    keyId: process.env.RAZORPAY_KEY_ID,
    keySecret: process.env.RAZORPAY_KEY_SECRET,
  },
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    apiKey: process.env.CLOUDINARY_API_KEY,
    apiSecret: process.env.CLOUDINARY_API_SECRET,
  },
  webPush: {
    publicKey: process.env.VAPID_PUBLIC_KEY,
    privateKey: process.env.VAPID_PRIVATE_KEY,
    subject: process.env.VAPID_SUBJECT || 'mailto:admin@owldeeway.com',
  },
  firebase: {
    projectId: process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT,
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    privateKey: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
    credentialsPath: process.env.GOOGLE_APPLICATION_CREDENTIALS,
  },
};

if (nodeEnv === 'production' && env.jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be configured with at least 32 characters in production');
}
if (!['lax', 'strict', 'none'].includes(authCookieSameSite)) {
  throw new Error('AUTH_COOKIE_SAME_SITE must be lax, strict, or none');
}
if (authCookieSameSite === 'none' && !authCookieSecure) {
  throw new Error('AUTH_COOKIE_SECURE must be true when AUTH_COOKIE_SAME_SITE is none');
}
if (!Number.isInteger(env.adminPasswordResetTtlMinutes)
  || env.adminPasswordResetTtlMinutes < 5
  || env.adminPasswordResetTtlMinutes > 60) {
  throw new Error('ADMIN_PASSWORD_RESET_TTL_MINUTES must be an integer between 5 and 60');
}
module.exports = env;
