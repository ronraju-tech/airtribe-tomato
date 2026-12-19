import { getTableColumns, inArray, sql } from 'drizzle-orm';
import type { IndexColumn, PgTable, PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { v5 as uuidv5 } from 'uuid';
import { DEMO_BRANDS } from './demo-data.js';
import { categories, itemModifierGroups, items, modifierGroups, modifiers, outletItems } from './modules/catalogue/schema.js';
import { DEMO_STAFF_DOMAIN, hashPassword } from './modules/identity/identity.public.js';
import { staffRoles, staffUsers } from './modules/identity/schema.js';
import { outletHours, outlets } from './modules/outlets/schema.js';
import { closeDb, platformDb } from './modules/platform/db.js';
import { brandDomains, brands } from './modules/tenant/schema.js';

const NS = 'b6f1c7a2-4e0d-4c8b-9a51-3d2e7f9a0c11';
/** Stable ids, so every run updates the same rows instead of adding new ones. */
export const demoId = (key: string) => uuidv5(key, NS);

/** A fake +91 7xxxxxxxxx number fixed per email. */
const demoPhone = (email: string) => `+917${String(parseInt(demoId(`phone:${email}`).replace(/-/g, '').slice(0, 12), 16) % 1e9).padStart(9, '0')}`;

type Tx = Parameters<Parameters<ReturnType<typeof platformDb>['transaction']>[0]>[0];

/** Insert, or on a key clash overwrite every given column except the key. */
async function upsert<T extends PgTable>(tx: Tx, table: T, key: string[], rows: Array<T['$inferInsert']>) {
  if (!rows.length) return;
  const cols = getTableColumns(table) as Record<string, { name: string }>;
  const set = Object.fromEntries(Object.keys(rows[0]!).filter((k) => !key.includes(k)).map((k) => [k, sql.raw(`excluded.${cols[k]!.name}`)]));
  const target = key.map((k) => (table as unknown as Record<string, IndexColumn>)[k]!);
  await tx.insert(table).values(rows).onConflictDoUpdate({ target, set: set as PgUpdateSetSource<T> });
}

/** A 12-sided polygon of radius km around a point, as GeoJSON. */
function circle(at: { lat: number; lng: number }, km: number) {
  const ring = Array.from({ length: 13 }, (_, i) => {
    const a = ((i % 12) / 12) * 2 * Math.PI;
    return [at.lng + (km / (111.32 * Math.cos((at.lat * Math.PI) / 180))) * Math.cos(a), at.lat + (km / 110.57) * Math.sin(a)];
  });
  return JSON.stringify({ type: 'Polygon', coordinates: [ring] });
}

/**
 * Seeds the demo brands in demo-data.ts with outlets, hours, delivery zones, menus and staff. Safe to re-run:
 * rows are upserted by stable ids. Staff passwords come from `password`; with none, new accounts get no password
 * and existing ones keep theirs.
 */
export async function seedDemoData(password?: string) {
  const passwordHash = password ? await hashPassword(password) : null;
  const staff: Array<{ email: string; role: string; brand?: string; outlet?: string }> = [];
  const summary: Array<{ brand: string; brandId: string; outlets: Array<{ name: string; outletId: string }> }> = [];

  await platformDb().transaction(async (tx) => {
    const person = async (email: string, name: string, roles: Array<{ role: (typeof staffRoles.$inferInsert)['role']; brandId?: string; outletId?: string }>) => {
      const id = demoId(`staff:${email}`);
      await tx.insert(staffUsers).values({ id, email, phone: demoPhone(email), passwordHash, name, status: 'active' }).onConflictDoUpdate({
        target: staffUsers.id,
        set: { name, phone: sql`excluded.phone`, status: 'active', passwordHash: sql`coalesce(excluded.password_hash, ${staffUsers.passwordHash})` },
      });
      await upsert(tx, staffRoles, ['id'], roles.map((r) => ({ id: demoId(`role:${email}:${r.role}:${r.brandId ?? ''}:${r.outletId ?? ''}`), staffId: id, brandId: r.brandId ?? null, outletId: r.outletId ?? null, role: r.role })));
    };

    await person(`admin${DEMO_STAFF_DOMAIN}`, 'Demo platform admin', [{ role: 'platform_admin' }]);
    staff.push({ email: `admin${DEMO_STAFF_DOMAIN}`, role: 'platform_admin' });

    for (const b of DEMO_BRANDS) {
      const brandId = demoId(`brand:${b.slug}`);
      await upsert(tx, brands, ['id'], [{ id: brandId, slug: b.slug, name: b.name, plan: b.plan, status: 'live', orderPrefix: b.prefix, theme: { primaryColor: b.primaryColor }, settings: { codEnabled: true, acceptTimeoutS: 180 } }]);
      await tx.insert(brandDomains).values({ host: `${b.slug}.localhost`, brandId }).onConflictDoNothing();

      // Catalogue: modifier groups first, then categories and items, then the links between them.
      const groupId = (k: string) => demoId(`group:${b.slug}:${k}`);
      await upsert(tx, modifierGroups, ['id'], Object.entries(b.groups).map(([k, g]) => ({ id: groupId(k), brandId, name: g.name, minSelect: g.min, maxSelect: g.max })));
      await upsert(tx, modifiers, ['id'], Object.entries(b.groups).flatMap(([k, g]) => g.options.map(([name, pricePaise], sort) => ({ id: demoId(`mod:${b.slug}:${k}:${name}`), brandId, groupId: groupId(k), name, pricePaise, sort }))));
      await upsert(tx, categories, ['id'], b.menu.map((c, sort) => ({ id: demoId(`cat:${b.slug}:${c.category}`), brandId, name: c.category, sort, archivedAt: null })));
      const itemId = (name: string) => demoId(`item:${b.slug}:${name}`);
      const all = b.menu.flatMap((c) => c.items.map((i, sort) => ({ ...i, sort, categoryId: demoId(`cat:${b.slug}:${c.category}`) })));
      await upsert(tx, items, ['id'], all.map((i) => ({
        id: itemId(i.name), brandId, categoryId: i.categoryId, name: i.name, description: i.description, basePricePaise: i.price,
        taxRateBp: 500, packagingPaise: i.packaging ?? 1000, vegType: i.veg, tags: i.tags ?? [], sort: i.sort, archivedAt: null,
      })));
      await upsert(tx, itemModifierGroups, ['itemId', 'groupId'], all.flatMap((i) => (i.mods ?? []).map((k, sort) => ({ itemId: itemId(i.name), groupId: groupId(k), brandId, sort }))));

      const owner = `owner.${b.slug}${DEMO_STAFF_DOMAIN}`;
      await person(owner, `${b.name} owner`, [{ role: 'brand_owner', brandId }]);
      staff.push({ email: owner, role: 'brand_owner', brand: b.name });

      const outletIds = b.outlets.map((o) => demoId(`outlet:${b.slug}:${o.key}`));
      await upsert(tx, outlets, ['id'], b.outlets.map((o, n) => ({
        id: outletIds[n]!, brandId, name: o.name, address: o.address, location: o.at, phone: o.phone, gstin: o.gstin, fssaiNo: o.fssaiNo,
        status: 'open' as const, pausedUntil: null, codEnabled: true, archivedAt: null,
      })));
      // Hours have no key of their own: replace the week.
      await tx.delete(outletHours).where(inArray(outletHours.outletId, outletIds));
      await tx.insert(outletHours).values(b.outlets.flatMap((o, n) => [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ outletId: outletIds[n]!, brandId, weekday, opens: o.hours[0], closes: o.hours[1] }))));

      for (const [n, o] of b.outlets.entries()) {
        const outletId = outletIds[n]!;
        await tx.execute(sql`insert into outlets.delivery_zones (id, brand_id, outlet_id, name, area, fee_rule, min_order_paise, priority)
          values (${demoId(`zone:${outletId}`)}, ${brandId}, ${outletId}, ${`Within ${o.zoneKm} km`}, st_geomfromgeojson(${circle(o.at, o.zoneKm)})::geography,
                  ${JSON.stringify({ basePaise: 2500, perKmPaise: 700, includedKm: 2, freeAbovePaise: 59900 })}::jsonb, ${o.minOrderPaise}, 0)
          on conflict (id) do update set name = excluded.name, area = excluded.area, fee_rule = excluded.fee_rule, min_order_paise = excluded.min_order_paise`);
        await upsert(tx, outletItems, ['outletId', 'itemId'], Object.entries(o.priceOverrides ?? {}).map(([name, price]) => ({ outletId, itemId: itemId(name), brandId, priceOverridePaise: price, available: true })));

        const manager = `manager.${b.slug}.${o.key}${DEMO_STAFF_DOMAIN}`;
        await person(manager, `${o.name} manager`, [{ role: 'outlet_manager', brandId, outletId }]);
        staff.push({ email: manager, role: 'outlet_manager', brand: b.name, outlet: o.name });
      }
      summary.push({ brand: b.name, brandId, outlets: b.outlets.map((o, n) => ({ name: o.name, outletId: outletIds[n]! })) });
    }
  });
  return { brands: summary, staff, passwordSet: !!password };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = await seedDemoData(process.env.SEED_STAFF_PASSWORD || undefined);
  console.log(JSON.stringify(result, null, 2));
  if (!result.passwordSet) console.log('SEED_STAFF_PASSWORD was not set: new staff accounts have no password, existing ones kept theirs.');
  await closeDb();
}
