import { Uuid } from './common.js';
import { z } from './zod.js';

export const BrandTheme = z
  .object({ primaryColor: z.string().optional(), logoKey: z.string().optional(), font: z.string().optional() })
  .catchall(z.unknown())
  .openapi('BrandTheme');

export const BrandSettings = z
  .object({ acceptTimeoutS: z.number().int().positive().optional(), codEnabled: z.boolean().optional() })
  .catchall(z.unknown())
  .openapi('BrandSettings');

export const PublicBrand = z
  .object({ id: Uuid, slug: z.string(), name: z.string(), theme: BrandTheme, codEnabled: z.boolean(), features: z.array(z.string()) })
  .openapi('PublicBrand');
export type PublicBrand = z.infer<typeof PublicBrand>;

export const AdminBrand = z
  .object({ id: Uuid, slug: z.string(), name: z.string(), plan: z.enum(['starter', 'growth', 'chain']), status: z.enum(['onboarding', 'live', 'suspended']), theme: BrandTheme, settings: BrandSettings })
  .openapi('AdminBrand');
export const PatchBrand = z.object({ name: z.string().min(1).max(120).optional(), theme: BrandTheme.optional(), settings: BrandSettings.optional() }).openapi('PatchBrand');

export const CreateBrand = z
  .object({ slug: z.string().regex(/^[a-z0-9-]{2,40}$/), name: z.string().min(1).max(120), plan: z.enum(['starter', 'growth', 'chain']), orderPrefix: z.string().regex(/^[A-Z]{2,4}$/) })
  .openapi('CreateBrand');
export const AddDomain = z.object({ host: z.string().min(3).max(253).transform((h) => h.toLowerCase()) }).openapi('AddDomain');
export const SetFlags = z.object({ flags: z.record(z.string().regex(/^[a-z0-9_.]+$/), z.boolean()) }).openapi('SetFlags');
export const SetBrandStatus = z.object({ status: z.enum(['onboarding', 'live', 'suspended']) }).openapi('SetBrandStatus');
