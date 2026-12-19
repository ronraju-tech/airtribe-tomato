import { v7 as uuidv7 } from 'uuid';
import { hashPassword } from './modules/identity/identity.public.js';
import { staffRoles, staffUsers } from './modules/identity/schema.js';
import { platformDb } from './modules/platform/platform.public.js';
import { brandDomains, brands } from './modules/tenant/schema.js';

export type Seed = Awaited<ReturnType<typeof seedDemo>>;

/** Two live test brands, a platform admin and one owner and one outlet staff member per brand. Password: "password123". */
export async function seedDemo() {
  const password = await hashPassword('password123');
  const db = platformDb();
  const mk = async (slug: string, name: string, prefix: string, n: number) => {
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
    return { id, slug, host: `${slug}.localhost`, ownerId, ownerEmail: `owner@${slug}.test`, staffId, outletId };
  };
  const a = await mk('masala-zone', 'Masala Zone', 'MZ', 1);
  const b = await mk('burger-barn', 'Burger Barn', 'BB', 2);
  const adminId = uuidv7();
  await db.insert(staffUsers).values({ id: adminId, email: 'admin@platform.test', phone: '+919000000099', passwordHash: password, name: 'Platform admin' });
  await db.insert(staffRoles).values({ id: uuidv7(), staffId: adminId, role: 'platform_admin' });
  return { a, b, adminId, adminEmail: 'admin@platform.test', password: 'password123' };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(JSON.stringify(await seedDemo(), null, 2));
  process.exit(0);
}
