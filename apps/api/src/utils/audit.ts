import type { AppDatabase } from '../db/index.js';
import { auditLogs } from '../db/schema.js';

export interface AuditInput {
  userId?: string | null;
  userRole?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  clientId?: string | null;
  before?: unknown;
  after?: unknown;
  ipAddress?: string | null;
}

export async function writeAuditLog(db: AppDatabase, input: AuditInput): Promise<void> {
  await db.insert(auditLogs).values({
    userId: input.userId ?? null,
    userRole: input.userRole ?? null,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    clientId: input.clientId ?? null,
    beforeJson: input.before ?? null,
    afterJson: input.after ?? null,
    ipAddress: input.ipAddress ?? null,
  });
}
