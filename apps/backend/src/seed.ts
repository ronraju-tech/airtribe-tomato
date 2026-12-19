import { sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { hashPassword } from './modules/identity/identity.public.js';
import { staffRoles, staffUsers } from './modules/identity/schema.js';
import { outletHours, outlets } from './modules/outlets/schema.js';
import { platformDb } from './modules/platform/platform.public.js';
import { brandDomains, brands } from './modules/tenant/schema.js';

export type Seed = Awaited<ReturnType<typeof seedDemo>>;

/** Two live test brands, a platform admin and one owner and one outlet staff member per brand. Password: "password123". */
export async function seedDemo() {
  const password = await hashPassword('password123');
  const db = platformDb();
  const mk = async (slug: string, name: string, prefix: string, n: number, at: { lat: number; lng: number }) => {
    const id = uuidv7();
    await db.insert(brands).values({ id, slug, name, plan: 'starter', status: 'live', orderPrefix: prefix, settings: { codEnabled: true } });
    await db.insert(brandDomains).values({ host: `${slug}.localhost`, brandId: id });
    const ownerId = uuidv7();
    await db.insert(staffUsers).values({ id: ownerId, email: `owner@${slug}.test`, phone: `+9190000000${n}0`, passwordHash: password, name: `${name} owner` });
    await db.insert(staffRoles).values({ id: uuidv7(), staffId: ownerId, brandId: id, role: 'brand_owner' });
    const outletId = uuidv7();
    const staffId = uuidv7();
    await db.insert(staffUsers).values({ id: staffId, email: `staff@${slug}.test`, phone: `+9190000000${n}1`, passwordHash: password, name: `${name} staff` });
    await db.insert(staffRoles).values({ id: uuidv7(), staffId, brandId: id, outletId, role: 'outlet_staff' });
    // One open outlet, open all week, delivering inside a box of about 5 km around it.
    await db.insert(outlets).values({ id: outletId, brandId: id, name: `${name} Central`, address: 'Demo address', location: at, gstin: '29ABCDE1234F1Z5', fssaiNo: '12345678901234', status: 'open' });
    await db.insert(outletHours).values([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ outletId, brandId: id, weekday, opens: '00:00', closes: '00:00' })));
    const d = 0.045;
    const ring = [[at.lng - d, at.lat - d], [at.lng + d, at.lat - d], [at.lng + d, at.lat + d], [at.lng - d, at.lat + d], [at.lng - d, at.lat - d]];
    await db.execute(sql`insert into outlets.delivery_zones (id, brand_id, outlet_id, name, area, fee_rule)
      values (${uuidv7()}, ${id}, ${outletId}, 'Nearby', st_geomfromgeojson(${JSON.stringify({ type: 'Polygon', coordinates: [ring] })})::geography,
              ${JSON.stringify({ basePaise: 3000, perKmPaise: 800, includedKm: 2, freeAbovePaise: 50000 })}::jsonb)`);
    return { id, slug, host: `${slug}.localhost`, ownerId, ownerEmail: `owner@${slug}.test`, staffId, outletId, location: at };
  };
  const a = await mk('masala-zone', 'Masala Zone', 'MZ', 1, { lat: 12.9716, lng: 77.5946 });
  const b = await mk('burger-barn', 'Burger Barn', 'BB', 2, { lat: 19.076, lng: 72.8777 });
  const adminId = uuidv7();
  await db.insert(staffUsers).values({ id: adminId, email: 'admin@platform.test', phone: '+919000000099', passwordHash: password, name: 'Platform admin' });
  await db.insert(staffRoles).values({ id: uuidv7(), staffId: adminId, role: 'platform_admin' });
  return { a, b, adminId, adminEmail: 'admin@platform.test', password: 'password123' };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(JSON.stringify(await seedDemo(), null, 2));
  process.exit(0);
}
