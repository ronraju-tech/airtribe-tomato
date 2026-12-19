import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';
import { config } from '../../config.js';
import { DomainError } from '../platform/platform.public.js';

export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const;
const prefix = (brandId: string, itemId: string) => `brands/${brandId}/items/${itemId}`;

/** A one-file upload token for this item: image types only, 5 MB, 10 minutes, under the brand's own path. */
export async function photoUploadToken(brandId: string, itemId: string, contentType: keyof typeof EXT) {
  const token = config().BLOB_READ_WRITE_TOKEN;
  if (!token) throw new DomainError('PROVIDER_UNAVAILABLE', 'Photo storage is not configured');
  const pathname = `${prefix(brandId, itemId)}.${EXT[contentType]}`;
  const clientToken = await generateClientTokenFromReadWriteToken({
    token, pathname, allowedContentTypes: [contentType], maximumSizeInBytes: PHOTO_MAX_BYTES,
    validUntil: Date.now() + 10 * 60_000, addRandomSuffix: true,
  });
  return { clientToken, pathname, maxBytes: PHOTO_MAX_BYTES };
}

/** Accepts only a Blob URL under this item's path, so one brand cannot point at another's files or any other host. */
export function checkPhotoUrl(brandId: string, itemId: string, url: string) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !u.hostname.endsWith('.public.blob.vercel-storage.com') || !u.pathname.startsWith(`/${prefix(brandId, itemId)}`)) {
    throw new DomainError('VALIDATION_FAILED', 'Photo URL must be an upload for this item');
  }
  return u.toString();
}
