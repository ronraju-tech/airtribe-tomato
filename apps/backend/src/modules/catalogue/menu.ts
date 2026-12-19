import type { Menu } from '@airtribe/contracts';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { getOutlet, outletStatusNow } from '../outlets/outlets.public.js';
import { db, DomainError, redis } from '../platform/platform.public.js';
import { categories, itemModifierGroups, items, modifierGroups, modifiers, outletItems, outletModifiers } from './schema.js';

export const menuKey = (outletId: string) => `menu:${outletId}`;
// shortcut: 60 s TTL so menus refresh even before the worker host (T60) runs the invalidation jobs; drop to hours once it does.
const MENU_TTL_S = 60;

/** Builds the outlet menu from the catalogue (LLD 5.7): outlet price overrides applied, unavailable items left out. */
export async function buildMenu(outletId: string, at = new Date()): Promise<Omit<Menu, 'outletStatus'>> {
  await getOutlet(outletId);
  const inStock = (until: Date | null | undefined) => !until || until <= at;
  const [cats, its, overrides, links, groups, mods, modStock] = await Promise.all([
    db().select().from(categories).where(isNull(categories.archivedAt)).orderBy(asc(categories.sort), asc(categories.name)),
    db().select().from(items).where(isNull(items.archivedAt)).orderBy(asc(items.sort), asc(items.name)),
    db().select().from(outletItems).where(eq(outletItems.outletId, outletId)),
    db().select().from(itemModifierGroups).orderBy(asc(itemModifierGroups.sort)),
    db().select().from(modifierGroups),
    db().select().from(modifiers).orderBy(asc(modifiers.sort), asc(modifiers.name)),
    db().select().from(outletModifiers).where(eq(outletModifiers.outletId, outletId)),
  ]);
  const ov = new Map(overrides.map((o) => [o.itemId, o]));
  const ms = new Map(modStock.map((m) => [m.modifierId, m.outOfStockUntil]));
  const groupById = new Map(groups.map((g) => [g.id, {
    id: g.id, name: g.name, minSelect: g.minSelect, maxSelect: g.maxSelect,
    modifiers: mods.filter((m) => m.groupId === g.id).map((m) => ({ id: m.id, name: m.name, pricePaise: m.pricePaise, inStock: inStock(ms.get(m.id)) })),
  }]));
  const menuItems = its.filter((i) => ov.get(i.id)?.available !== false).map((i) => ({
    categoryId: i.categoryId,
    item: {
      id: i.id, name: i.name, description: i.description, pricePaise: ov.get(i.id)?.priceOverridePaise ?? i.basePricePaise,
      vegType: i.vegType, photoKey: i.photoKey, tags: i.tags, inStock: inStock(ov.get(i.id)?.outOfStockUntil),
      modifierGroups: links.filter((l) => l.itemId === i.id).map((l) => groupById.get(l.groupId)!).filter(Boolean),
    },
  }));
  const known = new Set(cats.map((c) => c.id));
  const sections = [...cats.map((c) => ({ id: c.id as string | null, name: c.name })), { id: null, name: 'Other' }];
  return {
    outletId,
    version: at.getTime(),
    categories: sections
      .map((s) => ({ ...s, items: menuItems.filter((m) => (s.id ? m.categoryId === s.id : !m.categoryId || !known.has(m.categoryId))).map((m) => m.item) }))
      .filter((s) => s.items.length),
  };
}

/** Cached menu plus the live outlet status, with an ETag over the body. */
export async function readMenu(outletId: string): Promise<{ menu: Menu; etag: string }> {
  const key = menuKey(outletId);
  const hit = await redis().get(key);
  let base: Omit<Menu, 'outletStatus'>;
  if (hit) base = JSON.parse(hit);
  else {
    base = await buildMenu(outletId);
    await redis().set(key, JSON.stringify(base), 'EX', MENU_TTL_S);
  }
  const menu = { ...base, outletStatus: await outletStatusNow(outletId) };
  return { menu, etag: `"${createHash('sha1').update(JSON.stringify(menu)).digest('base64url')}"` };
}

/** Drops cached menus: one outlet, or every outlet listed. */
export async function invalidateMenus(outletIds: string[]) {
  if (outletIds.length) await redis().del(...outletIds.map(menuKey));
}

/** Refuses ids that are not this brand's rows (RLS hides them); foreign keys alone would accept another brand's id. */
export async function requireOwn(table: typeof items | typeof modifiers | typeof modifierGroups | typeof categories, ids: string[]) {
  const unique = [...new Set(ids)];
  if (!unique.length) return;
  const found = await db().select({ id: table.id }).from(table).where(inArray(table.id, unique));
  if (found.length !== unique.length) throw new DomainError('NOT_FOUND', 'Unknown catalogue reference');
}

/**
 * Live catalogue rows for pricing (LLD 5.6), read in the request transaction rather than from the menu cache,
 * so a quote never uses a stale price or stock flag. Unknown or archived items are simply absent.
 */
export async function getItemsForPricing(outletId: string, itemIds: string[], at = new Date()) {
  const ids = [...new Set(itemIds)];
  if (!ids.length) return new Map();
  const inStock = (until: Date | null | undefined) => !until || until <= at;
  const [its, overrides, links] = await Promise.all([
    db().select().from(items).where(and(inArray(items.id, ids), isNull(items.archivedAt))),
    db().select().from(outletItems).where(and(eq(outletItems.outletId, outletId), inArray(outletItems.itemId, ids))),
    db().select().from(itemModifierGroups).where(inArray(itemModifierGroups.itemId, ids)),
  ]);
  const groupIds = [...new Set(links.map((l) => l.groupId))];
  const [groups, mods] = groupIds.length
    ? await Promise.all([db().select().from(modifierGroups).where(inArray(modifierGroups.id, groupIds)), db().select().from(modifiers).where(inArray(modifiers.groupId, groupIds))])
    : [[], []];
  const modStock = mods.length ? await db().select().from(outletModifiers).where(and(eq(outletModifiers.outletId, outletId), inArray(outletModifiers.modifierId, mods.map((m) => m.id)))) : [];
  return new Map(its.map((i) => {
    const ov = overrides.find((o) => o.itemId === i.id);
    const gs = groups.filter((g) => links.some((l) => l.itemId === i.id && l.groupId === g.id));
    return [i.id, {
      id: i.id, name: i.name, basePricePaise: i.basePricePaise, overridePaise: ov?.priceOverridePaise ?? null, taxRateBp: i.taxRateBp, packagingPaise: i.packagingPaise,
      available: ov?.available !== false, inStock: inStock(ov?.outOfStockUntil),
      groups: gs.map((g) => ({ id: g.id, minSelect: g.minSelect, maxSelect: g.maxSelect })),
      modifiers: mods.filter((m) => gs.some((g) => g.id === m.groupId)).map((m) => ({ id: m.id, groupId: m.groupId, name: m.name, pricePaise: m.pricePaise, inStock: inStock(modStock.find((s) => s.modifierId === m.id)?.outOfStockUntil) })),
    }];
  }));
}
