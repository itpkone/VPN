import { S3Client, PutObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import mime from "mime";
import dotenv from "dotenv";
import { MultipartFile } from "@fastify/multipart";

dotenv.config();

const r2 = new S3Client({
    region: "auto",
    endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
        accessKeyId: process.env.R2_ACCESS_KEY!,
        secretAccessKey: process.env.R2_SECRET_KEY!,
    },
});

const BUCKET = process.env.R2_BUCKET!;
const R2_PUBLIC = process.env.R2_PUBLIC!;

export async function uploadToR2(
    file: MultipartFile,
    username: string
): Promise<{ file: string; key: string }> {
    if (!file.mimetype || !file.mimetype.startsWith('image/')) {
        throw new Error('Only image files are allowed');
    }

    const ext = mime.getExtension(file.mimetype) ?? 'png';
    const baseName = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const fileKey = `screens/${username}/${baseName}.${ext}`;

    const buffer = await file.toBuffer();

    await r2.send(
        new PutObjectCommand({
            Bucket: BUCKET,
            Key: fileKey,
            Body: buffer,
            ContentType: file.mimetype,
            CacheControl: 'public, max-age=31536000, immutable',
        })
    );

    return {
        file: `${R2_PUBLIC}/${fileKey}`,
        key: fileKey,
    };
}

export async function deleteFromR2(key: string): Promise<void> {
    try {
        await r2.send(
            new DeleteObjectCommand({
                Bucket: BUCKET,
                Key: key,
            })
        );
    } catch (err) {
        console.error(`[R2] Delete failed`, { key, error: err });
    }
}
