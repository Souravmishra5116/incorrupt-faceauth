import { db } from '../../db/index.ts';
import { auditLogs, notifications, securityEvents } from '../../db/schema.ts';

export interface AuditEntryInput {
  companyId?: number | null;
  actorUid: string;
  actorEmail?: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
}

export async function writeAuditLog(entry: AuditEntryInput): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      companyId: entry.companyId ?? null,
      actorUid: entry.actorUid,
      actorEmail: entry.actorEmail ?? '',
      actorRole: entry.actorRole,
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId ?? '',
      metadata: entry.metadata ?? {},
      ipAddress: entry.ipAddress ?? '',
    });
  } catch (err) {
    console.error('Failed to write audit log:', err);
  }
}

export async function createNotification(input: {
  companyId?: number | null;
  userId?: number | null;
  title: string;
  message: string;
  type?: 'info' | 'success' | 'warning' | 'alert';
}): Promise<void> {
  try {
    await db.insert(notifications).values({
      companyId: input.companyId ?? null,
      userId: input.userId ?? null,
      title: input.title,
      message: input.message,
      type: input.type ?? 'info',
    });
  } catch (err) {
    console.error('Failed to create notification:', err);
  }
}

export async function recordSecurityEvent(input: {
  companyId?: number | null;
  actorUid?: string;
  actorEmail?: string;
  eventType: string;
  severity?: 'low' | 'medium' | 'high' | 'critical';
  description: string;
  requestId?: string;
  ipAddress?: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    await db.insert(securityEvents).values({
      companyId: input.companyId ?? null,
      actorUid: input.actorUid ?? '',
      actorEmail: input.actorEmail ?? '',
      eventType: input.eventType,
      severity: input.severity ?? 'medium',
      description: input.description,
      requestId: input.requestId ?? '',
      ipAddress: input.ipAddress ?? '',
      metadata: input.metadata ?? {},
    });
  } catch (err) {
    console.error('Failed to record security event:', err);
  }
}

