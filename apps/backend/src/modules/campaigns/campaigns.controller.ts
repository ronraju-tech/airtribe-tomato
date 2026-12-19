import { CampaignInput, CampaignPatch, CampaignSchedule, SegmentInput, Uuid, type Campaign } from '@airtribe/contracts';
import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Patch, Post, Put, Req } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { and, count, desc, eq, inArray } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { config } from '../../config.js';
import { activeCouponCode, segmentCount } from '../crm/crm.public.js';
import { template } from '../notifications/notifications.public.js';
import { AccessRule, BRAND_ROLES, db, DomainError, enqueue, platformDb, type PipelineRequest, Zod } from '../platform/platform.public.js';
import { sendableAt } from './run.js';
import { campaignMessages, campaigns, segments } from './schema.js';

type Row = typeof campaigns.$inferSelect;

async function toCampaign(c: Row): Promise<Campaign> {
  const counts = await db().select({ status: campaignMessages.status, n: count() }).from(campaignMessages).where(eq(campaignMessages.campaignId, c.id)).groupBy(campaignMessages.status);
  const by = Object.fromEntries(counts.map((r) => [r.status, r.n]));
  return {
    id: c.id, name: c.name, segmentId: c.segmentId, channel: c.channel, templateKey: c.templateKey, vars: c.vars, couponId: c.couponId,
    scheduledAt: c.scheduledAt?.toISOString() ?? null, status: c.status,
    // delivered and failed receipts are also sends
    stats: { targeted: c.stats.targeted ?? 0, sent: (by.sent ?? 0) + (by.delivered ?? 0) + (by.failed ?? 0), delivered: by.delivered ?? 0, failed: by.failed ?? 0, skipped: by.skipped ?? 0 },
  };
}

async function find(id: string) {
  const [c] = await db().select().from(campaigns).where(eq(campaigns.id, id));
  if (!c) throw new DomainError('NOT_FOUND', 'Campaign not found');
  return c;
}
const draft = async (id: string) => {
  const c = await find(id);
  if (c.status !== 'draft') throw new DomainError('INVALID_TRANSITION', 'Only a draft campaign can be changed');
  return c;
};

async function check(b: Partial<CampaignInput>, brandId: string, current?: Row) {
  if (b.segmentId && !(await db().select({ id: segments.id }).from(segments).where(eq(segments.id, b.segmentId))).length) {
    throw new DomainError('VALIDATION_FAILED', 'Unknown segment', { field: 'segmentId' });
  }
  if (b.couponId && !(await activeCouponCode(b.couponId))) throw new DomainError('VALIDATION_FAILED', 'Unknown or inactive coupon', { field: 'couponId' });
  const channel = b.channel ?? current!.channel;
  const key = b.templateKey ?? current!.templateKey;
  if (!(await template(brandId, key, channel))) throw new DomainError('VALIDATION_FAILED', `No ${channel} template ${key}`, { field: 'templateKey' });
}

/** Segments (LLD 6.3) for brand owners and managers. */
@Controller('v1/admin/segments')
@AccessRule({ brand: 'token', auth: 'staff', roles: BRAND_ROLES, limit: 'admin' })
export class AdminSegmentsController {
  @Get()
  async list() {
    return { items: await db().select({ id: segments.id, name: segments.name, rules: segments.rules }).from(segments).orderBy(segments.name), nextCursor: null };
  }

  @Post()
  @HttpCode(201)
  async create(@Req() req: PipelineRequest, @Body(new Zod(SegmentInput)) b: SegmentInput) {
    const [s] = await db().insert(segments).values({ ...b, id: uuidv7(), brandId: req.brandId! }).returning({ id: segments.id, name: segments.name, rules: segments.rules });
    return s;
  }

  @Put(':segmentId')
  async replace(@Param('segmentId', new Zod(Uuid)) id: string, @Body(new Zod(SegmentInput)) b: SegmentInput) {
    const [s] = await db().update(segments).set(b).where(eq(segments.id, id)).returning({ id: segments.id, name: segments.name, rules: segments.rules });
    if (!s) throw new DomainError('NOT_FOUND', 'Segment not found');
    return s;
  }

  @Delete(':segmentId')
  @HttpCode(204)
  async remove(@Param('segmentId', new Zod(Uuid)) id: string) {
    if ((await db().select({ id: campaigns.id }).from(campaigns).where(eq(campaigns.segmentId, id)).limit(1)).length) {
      throw new DomainError('INVALID_TRANSITION', 'A campaign uses this segment');
    }
    if (!(await db().delete(segments).where(eq(segments.id, id)).returning()).length) throw new DomainError('NOT_FOUND', 'Segment not found');
  }

  @Get(':segmentId/preview')
  async preview(@Param('segmentId', new Zod(Uuid)) id: string) {
    const [s] = await db().select().from(segments).where(eq(segments.id, id));
    if (!s) throw new DomainError('NOT_FOUND', 'Segment not found');
    return { count: await segmentCount(s.rules) };
  }
}

/** Campaigns (LLD 6.3): draft, schedule, cancel; the worker sends in batches of 500. */
@Controller('v1/admin/campaigns')
@AccessRule({ brand: 'token', auth: 'staff', roles: BRAND_ROLES, limit: 'admin' })
export class AdminCampaignsController {
  @Get()
  async list() {
    const rows = await db().select().from(campaigns).orderBy(desc(campaigns.createdAt)).limit(100);
    const items: Campaign[] = [];
    for (const c of rows) items.push(await toCampaign(c)); // sequential: one connection per request transaction
    return { items, nextCursor: null };
  }

  @Post()
  @HttpCode(201)
  async create(@Req() req: PipelineRequest, @Body(new Zod(CampaignInput)) b: CampaignInput) {
    await check(b, req.brandId!);
    const [c] = await db().insert(campaigns).values({ ...b, couponId: b.couponId ?? null, id: uuidv7(), brandId: req.brandId!, status: 'draft', stats: {} }).returning();
    return toCampaign(c!);
  }

  @Get(':campaignId')
  async get(@Param('campaignId', new Zod(Uuid)) id: string) {
    return toCampaign(await find(id));
  }

  @Patch(':campaignId')
  async patch(@Req() req: PipelineRequest, @Param('campaignId', new Zod(Uuid)) id: string, @Body(new Zod(CampaignPatch)) b: CampaignPatch) {
    const current = await draft(id);
    await check(b, req.brandId!, current);
    const [c] = await db().update(campaigns).set(b).where(and(eq(campaigns.id, id), eq(campaigns.status, 'draft'))).returning();
    return toCampaign(c!);
  }

  @Delete(':campaignId')
  @HttpCode(204)
  async remove(@Param('campaignId', new Zod(Uuid)) id: string) {
    await draft(id);
    await db().delete(campaigns).where(eq(campaigns.id, id));
  }

  @Post(':campaignId/schedule')
  @HttpCode(200)
  async schedule(@Req() req: PipelineRequest, @Param('campaignId', new Zod(Uuid)) id: string, @Body(new Zod(CampaignSchedule)) b: { scheduledAt?: string }) {
    await draft(id);
    const asked = b.scheduledAt ? new Date(b.scheduledAt) : new Date();
    const at = sendableAt(asked < new Date() ? new Date() : asked);
    const [c] = await db().update(campaigns).set({ status: 'scheduled', scheduledAt: at }).where(eq(campaigns.id, id)).returning();
    await enqueue(`${id}:start`, 'campaigns.start', { brandId: req.brandId!, campaignId: id }, { runAt: at });
    return toCampaign(c!);
  }

  @Post(':campaignId/cancel')
  @HttpCode(200)
  async cancel(@Param('campaignId', new Zod(Uuid)) id: string) {
    const c = await find(id);
    if (c.status !== 'scheduled' && c.status !== 'sending') throw new DomainError('INVALID_TRANSITION', `A ${c.status} campaign cannot be cancelled`);
    const [r] = await db().update(campaigns).set({ status: 'cancelled' }).where(eq(campaigns.id, id)).returning();
    return toCampaign(r!);
  }
}

const DEV_SMS_SECRET = 'dev-sms-webhook-secret';
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** SMS delivery receipts. Message ids are unique across brands, so this needs no brand. */
@Controller('v1/hooks')
@AccessRule({ brand: 'none', auth: 'none' })
export class SmsHooksController {
  @Post('sms')
  @HttpCode(204)
  async receipt(@Headers('x-webhook-secret') secret: string | undefined, @Body() b: { messageId?: unknown; status?: unknown }) {
    const c = config();
    const expected = c.SMS_WEBHOOK_SECRET ?? (c.NODE_ENV === 'production' ? undefined : DEV_SMS_SECRET);
    if (!expected || !secret || !same(secret, expected)) throw new DomainError('UNAUTHENTICATED', 'Webhook secret does not match');
    if (typeof b.messageId !== 'string' || (b.status !== 'delivered' && b.status !== 'failed')) throw new DomainError('VALIDATION_FAILED', 'messageId and status are required');
    // shortcut: generic {messageId, status} body; map the real provider's receipt format once one is chosen.
    await platformDb().update(campaignMessages).set({ status: b.status })
      .where(and(eq(campaignMessages.messageId, b.messageId), inArray(campaignMessages.status, ['sent', 'delivered', 'failed'])));
  }
}
