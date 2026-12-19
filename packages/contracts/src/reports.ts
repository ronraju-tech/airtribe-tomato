import { Paise, Uuid } from './common.js';
import { z } from './zod.js';

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
/** Report filters (LLD 4.5). Days are IST calendar days, both ends included. */
export const ReportQuery = z
  .object({ from: Day, to: Day, outletId: Uuid.optional(), format: z.enum(['json', 'csv']).default('json') })
  .refine((q) => q.from <= q.to, { message: 'from must not be after to', path: ['from'] })
  .refine((q) => (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 <= 366, { message: 'At most 366 days', path: ['to'] });
export type ReportQuery = z.infer<typeof ReportQuery>;

const n = z.number().int();
const rows = <T extends z.ZodRawShape>(name: string, shape: T) => z.object({ items: z.array(z.object(shape)) }).openapi(name);
/** Sales count delivered and completed orders; cancelled counts rejections too. */
export const SalesReport = rows('SalesReport', {
  day: Day, outletId: Uuid, orders: n, completed: n, cancelled: n, codOrders: n, grossPaise: Paise, discountPaise: Paise, netPaise: Paise, aovPaise: Paise,
});
export const HourlyReport = rows('HourlyReport', { day: Day, hour: n, orders: n, netPaise: Paise });
export const ItemsReport = rows('ItemsReport', { itemId: Uuid, name: z.string(), qty: n, netPaise: Paise });
export const CouponsReport = rows('CouponsReport', { couponId: Uuid, code: z.string(), redemptions: n, discountPaise: Paise, netPaise: Paise });
export const DeliveryReport = rows('DeliveryReport', {
  partner: z.string(), jobs: n, delivered: n, failed: n, fallbacks: n, feePaise: Paise, avgAssignS: n.nullable(), avgDropS: n.nullable(),
});
export const RepeatReport = rows('RepeatReport', { month: z.string(), newCustomers: n, repeatCustomers: n, repeatRateBp: n });
