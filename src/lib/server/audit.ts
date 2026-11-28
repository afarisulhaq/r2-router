export function audit(db: D1Database, actor: string, action: string, subject: string, detail?: object) {
  return db.prepare('INSERT INTO administrative_audit VALUES (?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), actor, action, subject, detail ? JSON.stringify(detail) : null, new Date().toISOString());
}
