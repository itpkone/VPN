import 'dotenv/config';

export const env = {
    PORT: parseInt(process.env.PORT || '3070', 10),
    HOST: process.env.HOST || '0.0.0.0',
    MONGO_URL: process.env.MONGO_URL!,
    JWT_SECRET: process.env.JWT_SECRET!,
    JWT_EXPIRES: process.env.JWT_EXPIRES,
    NODE_ENV: process.env.NODE_ENV || 'production',
    XRAY_API_KEY: process.env.XRAY_API_KEY || '',
    // Public URL that Xray install scripts use to curl BE_PROXY from the
    // target VPS. MUST be reachable from the internet — localhost won't work
    // because the VPS's "localhost" is itself, not BE_PROXY.
    // Leave empty in dev to fall back to request Host header.
    BE_PUBLIC_URL: process.env.BE_PUBLIC_URL || '',
};