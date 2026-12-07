import 'dotenv/config';
import { S3Client, DeleteObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';

let r2: S3Client | undefined;

function r2Storage() {
    const { R2_ACCOUNT_ID, R2_ACCESS_KEY, R2_SECRET_KEY, R2_BUCKET } = process.env;
    if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY || !R2_SECRET_KEY || !R2_BUCKET) {
        throw new Error('R2 screenshot storage is not configured');
    }
    r2 ??= new S3Client({
        region: 'auto',
        endpoint: 'https://' + R2_ACCOUNT_ID + '.r2.cloudflarestorage.com',
        credentials: { accessKeyId: R2_ACCESS_KEY, secretAccessKey: R2_SECRET_KEY },
    });
    return { client: r2, bucket: R2_BUCKET };
}

export async function uploadToR2(key: string, body: Buffer, contentType: string) {
    const rawBase = process.env.R2_PUBLIC;
    if (!rawBase) throw new Error('R2_PUBLIC is required for R2 screenshot uploads');
    const base = new URL(rawBase);
    if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) {
        throw new Error('R2_PUBLIC must be an HTTPS base URL');
    }

    const { client, bucket } = r2Storage();
    await client.send(new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: 'private, no-store',
    }));
    const path = key.split('/').map(encodeURIComponent).join('/');
    return { file: base.href.replace(/\/$/, '') + '/' + path, key };
}

export async function deleteFromR2(key: string): Promise<void> {
    const { client, bucket } = r2Storage();
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}
