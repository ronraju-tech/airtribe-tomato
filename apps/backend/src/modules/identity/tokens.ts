import type { AccessClaims } from '@airtribe/contracts';
import { errors, generateKeyPair, importPKCS8, importSPKI, jwtVerify, SignJWT, type CryptoKey } from 'jose';
import { config } from '../../config.js';
import { DomainError, logger } from '../platform/platform.public.js';

const ACCESS_TTL_S = 15 * 60;
const IMPERSONATION_TTL_S = 30 * 60;

type Keys = { kid: string; sign: CryptoKey; verify: Map<string, CryptoKey> };
let keys: Promise<Keys> | undefined;

/** RS256 keys (LLD 7.1). Outside production a key pair is generated per process when none is configured. */
function loadKeys(): Promise<Keys> {
  return (keys ??= (async () => {
    const c = config();
    const verify = new Map<string, CryptoKey>();
    let sign: CryptoKey;
    if (c.JWT_PRIVATE_KEY) {
      sign = await importPKCS8(c.JWT_PRIVATE_KEY.replace(/\\n/g, '\n'), 'RS256', { extractable: true });
    } else {
      logger.warn('JWT_PRIVATE_KEY not set: using an ephemeral key pair');
      const pair = await generateKeyPair('RS256', { extractable: true });
      sign = pair.privateKey;
      verify.set(c.JWT_KID, pair.publicKey);
    }
    for (const [kid, pem] of Object.entries(JSON.parse(c.JWT_PUBLIC_KEYS ?? '{}') as Record<string, string>)) {
      verify.set(kid, await importSPKI(pem.replace(/\\n/g, '\n'), 'RS256'));
    }
    if (!verify.has(c.JWT_KID)) {
      // Derive the public half of the configured private key.
      const { createPublicKey } = await import('node:crypto');
      const pem = createPublicKey(c.JWT_PRIVATE_KEY!.replace(/\\n/g, '\n')).export({ type: 'spki', format: 'pem' }).toString();
      verify.set(c.JWT_KID, await importSPKI(pem, 'RS256'));
    }
    return { kid: c.JWT_KID, sign, verify };
  })());
}

export async function signAccess(claims: AccessClaims): Promise<string> {
  const k = await loadKeys();
  const { sub, ...rest } = claims;
  return new SignJWT(rest)
    .setProtectedHeader({ alg: 'RS256', kid: k.kid })
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime(`${claims.imp ? IMPERSONATION_TTL_S : ACCESS_TTL_S}s`)
    .sign(k.sign);
}

export async function verifyAccess(token: string): Promise<AccessClaims> {
  const k = await loadKeys();
  try {
    const { payload } = await jwtVerify(token, async (h) => {
      const key = h.kid ? k.verify.get(h.kid) : undefined;
      if (!key) throw new DomainError('UNAUTHENTICATED', 'Unknown signing key');
      return key;
    }, { algorithms: ['RS256'] });
    if (!payload.sub || (payload.typ !== 'customer' && payload.typ !== 'staff')) throw new DomainError('UNAUTHENTICATED');
    return { sub: payload.sub, typ: payload.typ, bid: (payload.bid as string | null) ?? null, roles: (payload.roles as AccessClaims['roles']) ?? [], oids: (payload.oids as string[]) ?? [], ...(payload.imp ? { imp: payload.imp as string } : {}) };
  } catch (e) {
    if (e instanceof DomainError) throw e;
    if (e instanceof errors.JWTExpired) throw new DomainError('TOKEN_EXPIRED');
    throw new DomainError('UNAUTHENTICATED');
  }
}

