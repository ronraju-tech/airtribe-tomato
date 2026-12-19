import { createHash, randomBytes } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { DomainError, platformDb } from '../platform/platform.public.js';
import { refreshTokens } from './schema.js';

const TTL_MS = 30 * 24 * 3600 * 1000;
const sha256 = (t: string) => createHash('sha256').update(t).digest('hex');

type Subject = { subjectType: 'customer' | 'staff'; subjectId: string; brandId: string | null; deviceId?: string | null };

/** Random 256-bit token, stored as a SHA-256 hash (LLD 7.1). */
export async function issueRefresh(s: Subject, familyId: string = uuidv7()): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await platformDb().insert(refreshTokens).values({
    id: uuidv7(), familyId, subjectType: s.subjectType, subjectId: s.subjectId, brandId: s.brandId,
    tokenHash: sha256(token), deviceId: s.deviceId ?? null, expiresAt: new Date(Date.now() + TTL_MS),
  });
  return token;
}

/** Single use: revokes the token and returns a new one in the same family. Reuse of a revoked token revokes the family. */
export async function rotateRefresh(token: string): Promise<{ subject: Subject; token: string }> {
  const [row] = await platformDb().select().from(refreshTokens).where(eq(refreshTokens.tokenHash, sha256(token)));
  if (!row) throw new DomainError('UNAUTHENTICATED', 'Unknown refresh token');
  const [claimed] = await platformDb().update(refreshTokens).set({ revokedAt: new Date() })
    .where(and(eq(refreshTokens.id, row.id), isNull(refreshTokens.revokedAt))).returning();
  if (!claimed) {
    await platformDb().update(refreshTokens).set({ revokedAt: new Date() }).where(and(eq(refreshTokens.familyId, row.familyId), isNull(refreshTokens.revokedAt)));
    throw new DomainError('UNAUTHENTICATED', 'Refresh token reused; session revoked');
  }
  if (row.expiresAt < new Date()) throw new DomainError('TOKEN_EXPIRED', 'Refresh token expired');
  const subject: Subject = { subjectType: row.subjectType, subjectId: row.subjectId, brandId: row.brandId, deviceId: row.deviceId };
  return { subject, token: await issueRefresh(subject, row.familyId) };
}

export async function revokeRefresh(token: string) {
  await platformDb().update(refreshTokens).set({ revokedAt: new Date() }).where(and(eq(refreshTokens.tokenHash, sha256(token)), isNull(refreshTokens.revokedAt)));
}

/** Signs a subject out everywhere: revokes every live refresh token. Access tokens lapse on their own. */
export async function revokeSubject(subjectType: 'customer' | 'staff', subjectId: string) {
  await platformDb().update(refreshTokens).set({ revokedAt: new Date() })
    .where(and(eq(refreshTokens.subjectType, subjectType), eq(refreshTokens.subjectId, subjectId), isNull(refreshTokens.revokedAt)));
}
