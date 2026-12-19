import { sql } from 'drizzle-orm';
import { platformDb } from './db.js';

/** Appends to audit.audit_log (LLD 2: audit.record). */
export async function audit(e: { brandId: string | null; actorId: string; actorRole: string; action: string; targetType?: string; targetId?: string; before?: unknown; after?: unknown; ip?: string }) {
  await platformDb().execute(sql`
    insert into audit.audit_log (brand_id, actor_id, actor_role, action, target_type, target_id, before, after, ip)
    values (${e.brandId}, ${e.actorId}, ${e.actorRole}, ${e.action}, ${e.targetType ?? null}, ${e.targetId ?? null},
      ${e.before === undefined ? null : JSON.stringify(e.before)}::jsonb, ${e.after === undefined ? null : JSON.stringify(e.after)}::jsonb, ${e.ip ?? null}::inet)`);
}
