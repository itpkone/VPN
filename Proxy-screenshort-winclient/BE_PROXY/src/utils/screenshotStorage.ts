import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import type { MultipartFile } from '@fastify/multipart';
import OSS from 'ali-oss';
import mime from 'mime';
import { deleteFromR2, uploadToR2 } from './r2ScreenshotStorage';

const prefix = 'screens/';
const marker = 'oss:';
let client: OSS | undefined;

function ossConfig() {
    const { OSS_BUCKET, OSS_ACCESS_KEY_ID, OSS_ACCESS_KEY_SECRET, OSS_REGION } = process.env;
    if (!OSS_BUCKET || !OSS_ACCESS_KEY_ID || !OSS_ACCESS_KEY_SECRET || !OSS_REGION) return;
    return {
        bucket: OSS_BUCKET,
        accessKeyId: OSS_ACCESS_KEY_ID,
        accessKeySecret: OSS_ACCESS_KEY_SECRET,
        region: OSS_REGION,
    };
}

export function hasOssScreenshotStorage() {
    return Boolean(ossConfig());
}

function ossClient() {
    const config = ossConfig();
    if (!config) throw new Error('OSS screenshot storage is not configured');
    return client ??= new OSS({ ...config, secure: true, authorizationV4: true });
}

export async function uploadScreenshot(file: MultipartFile, username: string) {
    if (!file.mimetype?.startsWith('image/')) throw new Error('Only image files are allowed');

    const provider = process.env.SCREENSHOT_BUCKET_PROVIDER ?? 'oss';
    if (provider !== 'oss' && provider !== 'r2') {
        throw new Error('SCREENSHOT_BUCKET_PROVIDER must be oss or r2');
    }

    const ext = mime.getExtension(file.mimetype) ?? 'png';
    const key = prefix + encodeURIComponent(username) + '/' + randomUUID() + '.' + ext;
    const bytes = await file.toBuffer();
    if (provider === 'r2') return uploadToR2(key, bytes, file.mimetype);

    await ossClient().put(key, bytes, {
        mime: file.mimetype,
        headers: { 'Cache-Control': 'private, no-store' },
    });
    const reference = marker + key;
    return { file: reference, key: reference };
}

export async function screenshotUrl(reference: string, legacyUrl: (value: string) => string | null) {
    if (!reference.startsWith(marker)) return legacyUrl(reference);
    const key = reference.slice(marker.length);
    if (!key.startsWith(prefix) || key.length <= prefix.length) return null;
    return ossClient().signatureUrlV4('GET', 900, undefined, key);
}

export async function screenshotFiles(
    files: readonly { file: string; thumbnail?: string }[],
    legacyUrl: (value: string) => string | null,
) {
    const resolved = await Promise.all(files.map(async ({ file, thumbnail }) => {
        const original = await screenshotUrl(file, legacyUrl);
        if (!original) return null;
        const preview = thumbnail && thumbnail !== file
            ? await screenshotUrl(thumbnail, legacyUrl)
            : null;
        return { file: original, thumbnail: preview ?? original };
    }));
    return resolved.filter(item => item !== null);
}

export async function deleteScreenshot(reference: string) {
    if (reference.startsWith(marker)) {
        await ossClient().delete(reference.slice(marker.length));
    } else {
        await deleteFromR2(reference);
    }
}
