// Drizzle audit writer shared by D1/SQLite and Neon/PostgreSQL.
export function audit(db: any, schema: any, actor: string, action: string, subject: string, detail?: object) {
  return db.insert(schema.administrativeAudit).values({
    id: crypto.randomUUID(), actorId: actor, action, subject,
    detail: detail ? JSON.stringify(detail) : null,
    createdAt: new Date().toISOString()
  });
}
