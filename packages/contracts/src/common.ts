import { z } from './zod.js';

export const Uuid = z.uuid();
/** Indian mobile number in E.164 form, e.g. +919812345678. */
export const Phone = z.string().regex(/^\+91[6-9]\d{9}$/, 'Expected an Indian mobile number as +91XXXXXXXXXX').openapi({ example: '+919812345678' });
export const Paise = z.number().int().nonnegative();

export const Page = <T extends z.ZodTypeAny>(item: T) => z.object({ items: z.array(item), nextCursor: z.string().nullable() });
