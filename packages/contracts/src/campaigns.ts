import { Uuid } from './common.js';
import { z } from './zod.js';

/** Customer segments and campaigns (LLD 3.3, 6.3). */
export const SegmentRules = z
  .object({ minOrders: z.number().int().min(0).optional(), inactiveDays: z.number().int().min(1).max(3650).optional() })
  .openapi('SegmentRules');
export const SegmentInput = z.object({ name: z.string().trim().min(1).max(80), rules: SegmentRules }).openapi('SegmentInput');
export type SegmentInput = z.infer<typeof SegmentInput>;
export const Segment = SegmentInput.extend({ id: Uuid }).openapi('Segment');
export type Segment = z.infer<typeof Segment>;
export const SegmentPreview = z.object({ count: z.number().int() }).openapi('SegmentPreview');

const Vars = z.record(z.string().regex(/^\w+$/), z.string().max(200));
export const CampaignInput = z
  .object({
    name: z.string().trim().min(1).max(80),
    segmentId: Uuid,
    channel: z.enum(['push', 'sms']),
    templateKey: z.string().regex(/^\w+$/).default('promo_offer'),
    vars: Vars.default({}),
    couponId: Uuid.nullable().optional(),
  })
  .openapi('CampaignInput');
export type CampaignInput = z.infer<typeof CampaignInput>;
export const CampaignPatch = CampaignInput.partial().openapi('CampaignPatch');
export type CampaignPatch = z.infer<typeof CampaignPatch>;
export const CampaignSchedule = z.object({ scheduledAt: z.iso.datetime({ offset: true }).optional() }).openapi('CampaignSchedule');
export const CampaignStats = z
  .object({ targeted: z.number().int(), sent: z.number().int(), delivered: z.number().int(), failed: z.number().int(), skipped: z.number().int() })
  .openapi('CampaignStats');
export const Campaign = z
  .object({
    id: Uuid, name: z.string(), segmentId: Uuid, channel: z.enum(['push', 'sms']), templateKey: z.string(), vars: Vars, couponId: Uuid.nullable(),
    scheduledAt: z.string().nullable(), status: z.enum(['draft', 'scheduled', 'sending', 'sent', 'cancelled']), stats: CampaignStats,
  })
  .openapi('Campaign');
export type Campaign = z.infer<typeof Campaign>;
