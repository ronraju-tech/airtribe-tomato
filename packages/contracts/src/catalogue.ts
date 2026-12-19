import { Paise, Uuid } from './common.js';
import { z } from './zod.js';

export const CategoryInput = z.object({ name: z.string().min(1).max(80), sort: z.number().int().default(0) }).openapi('CategoryInput');
export const Category = CategoryInput.extend({ id: Uuid }).openapi('Category');

export const ItemInput = z
  .object({
    categoryId: Uuid.nullable().optional(),
    name: z.string().min(1).max(120),
    description: z.string().max(1000).nullable().optional(),
    basePricePaise: Paise,
    taxRateBp: z.number().int().min(0).max(2800).default(500),
    packagingPaise: Paise.default(0),
    vegType: z.enum(['veg', 'non_veg', 'egg']).nullable().optional(),
    tags: z.array(z.string().max(30)).max(20).default([]),
    sort: z.number().int().default(0),
  })
  .openapi('ItemInput');
export const Item = ItemInput.extend({ id: Uuid, photoKey: z.string().nullable(), modifierGroupIds: z.array(Uuid) }).openapi('Item');

export const ModifierGroupInput = z
  .object({ name: z.string().min(1).max(80), minSelect: z.number().int().min(0).default(0), maxSelect: z.number().int().min(1).default(1) })
  .refine((g) => g.maxSelect >= g.minSelect, 'maxSelect must be at least minSelect')
  .openapi('ModifierGroupInput');
export const ModifierGroup = z.object({ id: Uuid, name: z.string(), minSelect: z.number().int(), maxSelect: z.number().int() }).openapi('ModifierGroup');

export const ModifierInput = z.object({ groupId: Uuid, name: z.string().min(1).max(80), pricePaise: Paise.default(0), sort: z.number().int().default(0) }).openapi('ModifierInput');
export const Modifier = ModifierInput.extend({ id: Uuid }).openapi('Modifier');

export const ItemModifierGroups = z.object({ groupIds: z.array(Uuid).max(20) }).openapi('ItemModifierGroups');
export const OutletItemOverride = z.object({ priceOverridePaise: Paise.nullable(), available: z.boolean() }).openapi('OutletItemOverride');

export const StockUpdate = z
  .object({
    items: z.array(z.object({ itemId: Uuid, outOfStockUntil: z.iso.datetime().nullable() })).max(500).default([]),
    modifiers: z.array(z.object({ modifierId: Uuid, outOfStockUntil: z.iso.datetime().nullable() })).max(500).default([]),
  })
  .openapi('StockUpdate');

/** The cached outlet menu (LLD 5.7): prices already resolved for the outlet; stock shown as of the read. */
export const Menu = z
  .object({
    outletId: Uuid,
    version: z.number().int(),
    outletStatus: z.enum(['open', 'paused', 'closed']),
    categories: z.array(z.object({
      id: Uuid.nullable(),
      name: z.string(),
      items: z.array(z.object({
        id: Uuid, name: z.string(), description: z.string().nullable(), pricePaise: Paise, vegType: z.string().nullable(),
        photoKey: z.string().nullable(), tags: z.array(z.string()), inStock: z.boolean(),
        modifierGroups: z.array(z.object({
          id: Uuid, name: z.string(), minSelect: z.number().int(), maxSelect: z.number().int(),
          modifiers: z.array(z.object({ id: Uuid, name: z.string(), pricePaise: Paise, inStock: z.boolean() })),
        })),
      })),
    })),
  })
  .openapi('Menu');
export type Menu = z.infer<typeof Menu>;
