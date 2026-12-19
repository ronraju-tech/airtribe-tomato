import { and, eq, isNull, or } from 'drizzle-orm';
import { db, logger } from '../platform/platform.public.js';
import { push, sms } from './instances.js';
import { templates } from './schema.js';

const SENDER_ID = 'ATRIBE'; // shortcut: one platform sender id; per-brand headers once brands register their own on DLT

/** The brand's template, else the platform default. */
export async function template(brandId: string, key: string, channel: 'push' | 'sms' | 'call') {
  const rows = await db().select().from(templates)
    .where(and(eq(templates.key, key), eq(templates.channel, channel), or(isNull(templates.brandId), eq(templates.brandId, brandId))));
  return rows.find((r) => r.brandId) ?? rows[0];
}
const SLOT = /{{(\w+)}}/g;
export const render = (body: string, vars: Record<string, string>) => body.replace(SLOT, (_, k: string) => vars[k] ?? '');
/** DLT templates take positional values in slot order. */
export const slotValues = (body: string, vars: Record<string, string>) => [...body.matchAll(SLOT)].map((m) => vars[m[1]!] ?? '');

/** Sends a templated SMS; returns the provider's message id, or null when the brand has no such template. */
export async function sendSms(brandId: string, key: string, to: string, vars: Record<string, string>) {
  const t = await template(brandId, key, 'sms');
  if (!t?.dltTemplateId) { logger.warn({ key }, 'no sms template'); return null; }
  return (await sms.send({ to, dltTemplateId: t.dltTemplateId, senderId: SENDER_ID, vars: slotValues(t.body, vars) })).messageId;
}

/** Sends a templated push; returns the tokens the provider reported as invalid, or null when there is no template. */
export async function sendPush(brandId: string, key: string, tokens: string[], vars: Record<string, string>, data: Record<string, string>) {
  const t = await template(brandId, key, 'push');
  if (!t || !tokens.length) return null;
  return (await push.send({ brandId, tokens, title: t.title ?? '', body: render(t.body, vars), data })).invalidTokens;
}

