'use strict';
const { nowIso, clientIp } = require('./util');

// Records an audit event. Never throws: auditing must not break the primary action,
// though every caller invokes it inside the same transaction when atomicity matters.
async function audit(db, req, action, { status = 'SUCCESS', target = '', details = null, actor = null } = {}) {
  try {
    const a = actor || (req && (req.user || req.sessionUser)) || null;
    const detailsStr = details == null ? '' : (typeof details === 'string' ? details.slice(0, 4000) : JSON.stringify(details).slice(0, 4000));
    await db.prepare('INSERT INTO audit_logs (actor_id, actor_email, action, status, target, details, ip, created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(a ? a.id : null, a ? a.email : 'SYSTEM', action, status, String(target || '').slice(0, 120), detailsStr, req ? clientIp(req) : '', nowIso());
  } catch (err) {
    console.error('[audit] failed:', err.message);
  }
}

async function auditTx(db, req, action, opts) {
  const a = (opts && opts.actor) || (req && (req.user || req.sessionUser)) || null;
  const detailsStr = opts && opts.details != null ? JSON.stringify(opts.details).slice(0, 4000) : '';
  await db.prepare('INSERT INTO audit_logs (actor_id, actor_email, action, status, target, details, ip, created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(a ? a.id : null, a ? a.email : 'SYSTEM', action, (opts && opts.status) || 'SUCCESS', String((opts && opts.target) || '').slice(0, 120), detailsStr, req ? clientIp(req) : '', nowIso());
}

module.exports = { audit, auditTx };
