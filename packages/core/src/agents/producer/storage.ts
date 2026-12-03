import { copyFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export interface BlobStore {
  putFile(key: string, localPath: string, contentType: string): Promise<void>;
  /** A URL a third party (YouTube) can GET for `ttlSec` seconds. */
  presignGet(key: string, ttlSec: number): Promise<string>;
}

export type S3Env = { S3_ENDPOINT?: string; S3_BUCKET?: string; S3_ACCESS_KEY?: string; S3_SECRET_KEY?: string; S3_REGION?: string };

/** S3-compatible store (MinIO locally, R2/S3 in production). The bucket must be reachable by YouTube for thumbnails. */
export function createS3BlobStore(env: S3Env): BlobStore {
  const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY } = env;
  if (!S3_BUCKET || !S3_ACCESS_KEY || !S3_SECRET_KEY) throw new Error("S3_BUCKET, S3_ACCESS_KEY and S3_SECRET_KEY are required");
  const client = new S3Client({
    region: env.S3_REGION ?? "us-east-1",
    ...(S3_ENDPOINT ? { endpoint: S3_ENDPOINT, forcePathStyle: true } : {}),
    credentials: { accessKeyId: S3_ACCESS_KEY, secretAccessKey: S3_SECRET_KEY },
  });
  return {
    async putFile(key, localPath, contentType) {
      await client.send(new PutObjectCommand({ Bucket: S3_BUCKET, Key: key, Body: await readFile(localPath), ContentType: contentType }));
    },
    presignGet(key, ttlSec) {
      return getSignedUrl(client, new GetObjectCommand({ Bucket: S3_BUCKET, Key: key }), { expiresIn: ttlSec });
    },
  };
}

/** Filesystem store served by the web app's /api/media route. Dev and tests only: YouTube cannot reach localhost. */
export function createFsBlobStore(root: string, publicBaseUrl: string): BlobStore {
  return {
    async putFile(key, localPath) {
      const dest = join(root, key);
      await mkdir(dirname(dest), { recursive: true });
      await copyFile(localPath, dest);
    },
    async presignGet(key) {
      return `${publicBaseUrl.replace(/\/$/, "")}/${key}`;
    },
  };
}
