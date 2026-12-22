import { query } from '../db/pool.js';

export async function logAudit(
  {
    actorType,
    actorId = null,
    actorName = null,
    action,
    targetType = null,
    targetId = null,
    ip = null,
    meta = null,
  },
  client = null
) {
  try {
    await query(
      `INSERT INTO audit_logs(actor_type, actor_id, actor_name, action, target_type, target_id, ip, meta)
       VALUES($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
      [
        actorType,
        actorId,
        actorName,
        action,
        targetType,
        targetId !== null && targetId !== undefined ? String(targetId) : null,
        ip,
        meta ? JSON.stringify(meta) : null,
      ],
      client
    );
  } catch (err) {
    // Re-throw inside an explicit transaction only if caller expects strictness;
    // for best-effort read auditing, log the failure cleanly.
    if (client) throw err;
    console.error('[audit] failed to record audit event:', action, err.message);
  }
}
