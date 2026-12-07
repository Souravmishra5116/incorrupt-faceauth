import { eq, and, desc } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  subscriptions,
  plans,
  licenses,
  apiKeys,
  subscriptionChangeHistory,
} from '../../db/schema.ts';
import { createNotification, writeAuditLog } from './auditService.ts';

export async function promotePendingSubscriptionIfDue(companyId: number): Promise<{
  subscription: typeof subscriptions.$inferSelect | null;
  plan: typeof plans.$inferSelect | null;
  promoted: boolean;
}> {
  const activeSubs = await db
    .select({ sub: subscriptions, plan: plans })
    .from(subscriptions)
    .innerJoin(plans, eq(subscriptions.planId, plans.id))
    .where(and(eq(subscriptions.companyId, companyId), eq(subscriptions.status, 'active')))
    .orderBy(desc(subscriptions.createdAt))
    .limit(1);

  const activeSub = activeSubs[0]?.sub ?? null;
  const activePlan = activeSubs[0]?.plan ?? null;

  if (
    !activeSub ||
    !activeSub.pendingPlanId ||
    !activeSub.pendingChangeEffectiveAt ||
    new Date(activeSub.pendingChangeEffectiveAt) > new Date()
  ) {
    return { subscription: activeSub, plan: activePlan, promoted: false };
  }

  const [pendingPlan] = await db
    .select()
    .from(plans)
    .where(eq(plans.id, activeSub.pendingPlanId))
    .limit(1);

  if (!pendingPlan) {
    return { subscription: activeSub, plan: activePlan, promoted: false };
  }

  const nextTier =
    pendingPlan.billingCycle === 'free'
      ? 'free'
      : pendingPlan.billingCycle === 'enterprise'
        ? 'enterprise'
        : 'paid';

  const custom = (activeSub.pendingCustomSettings || {}) as Record<string, unknown>;
  const now = new Date();
  let nextExpires: Date | null = null;
  if (custom.expiresAt && typeof custom.expiresAt === 'string') {
    const d = new Date(custom.expiresAt);
    if (!Number.isNaN(d.getTime()) && d > now) {
      nextExpires = d;
    }
  }
  if (!nextExpires && pendingPlan.billingCycle !== 'free' && pendingPlan.billingCycle !== 'lifetime') {
    const d = new Date(now);
    if (pendingPlan.billingCycle === 'monthly') d.setMonth(d.getMonth() + 1);
    else if (pendingPlan.billingCycle === 'quarterly') d.setMonth(d.getMonth() + 3);
    else if (pendingPlan.billingCycle === 'half_yearly') d.setMonth(d.getMonth() + 6);
    else if (pendingPlan.billingCycle === 'yearly') d.setFullYear(d.getFullYear() + 1);
    nextExpires = d;
  }

  const outcome = await db.transaction(async (tx) => {
    const [promotedSub] = await tx
      .update(subscriptions)
      .set({
        planId: pendingPlan.id,
        customPriceCents:
          typeof custom.customPriceCents === 'number' ? custom.customPriceCents : activeSub.customPriceCents,
        pendingPlanId: null,
        pendingChangeEffectiveAt: null,
        pendingCustomSettings: null,
        expiresAt: nextExpires,
        updatedAt: now,
      })
      .where(eq(subscriptions.id, activeSub.id))
      .returning();

    await tx
      .update(licenses)
      .set({
        tier: nextTier,
        allowedPlatforms: Array.isArray(custom.allowedPlatforms)
          ? custom.allowedPlatforms.map(String)
          : pendingPlan.allowedPlatforms,
        deviceLimit: typeof custom.deviceLimit === 'number' ? custom.deviceLimit : pendingPlan.deviceLimit,
        apiLimitMonthly:
          typeof custom.apiLimitMonthly === 'number' ? custom.apiLimitMonthly : pendingPlan.apiLimitMonthly,
        authLimitMonthly:
          typeof custom.authLimitMonthly === 'number' ? custom.authLimitMonthly : pendingPlan.authLimitMonthly,
        enrollmentLimitMonthly:
          typeof custom.enrollmentLimitMonthly === 'number'
            ? custom.enrollmentLimitMonthly
            : pendingPlan.enrollmentLimitMonthly,
        appLimit: typeof custom.appLimit === 'number' ? custom.appLimit : pendingPlan.appLimit,
        gpsAccess: custom.gpsAccess !== undefined ? Boolean(custom.gpsAccess) : pendingPlan.gpsEnabled,
        livenessAccess:
          custom.livenessAccess !== undefined ? Boolean(custom.livenessAccess) : pendingPlan.livenessEnabled,
        duplicateDetectionEnabled:
          custom.duplicateDetectionEnabled !== undefined
            ? Boolean(custom.duplicateDetectionEnabled)
            : pendingPlan.duplicateDetectionEnabled,
        voiceInstructionsEnabled:
          custom.voiceInstructionsEnabled !== undefined
            ? Boolean(custom.voiceInstructionsEnabled)
            : pendingPlan.voiceInstructionsEnabled,
        maxTransferCount:
          typeof custom.maxTransferCount === 'number' ? custom.maxTransferCount : pendingPlan.transferLimit,
        expiresAt: nextExpires,
        offlineEntitlementToken: null,
        offlineExpiresAt: null,
      })
      .where(eq(licenses.companyId, companyId));

    let revokedProdKeys = 0;
    if (nextTier === 'free') {
      const revoked = await tx
        .update(apiKeys)
        .set({ status: 'revoked', revokedAt: now })
        .where(
          and(
            eq(apiKeys.companyId, companyId),
            eq(apiKeys.environment, 'production'),
            eq(apiKeys.status, 'active')
          )
        )
        .returning({ id: apiKeys.id });
      revokedProdKeys = revoked.length;
    }

    await tx.insert(subscriptionChangeHistory).values({
      companyId,
      subscriptionId: promotedSub.id,
      previousPlanId: activePlan?.id ?? null,
      previousPlanName: activePlan?.name ?? 'None',
      newPlanId: pendingPlan.id,
      newPlanName: pendingPlan.name,
      actionType: 'change',
      applyTiming: 'next_renewal',
      previousSnapshot: { planId: activePlan?.id, planName: activePlan?.name },
      newSnapshot: { planId: pendingPlan.id, planName: pendingPlan.name, revokedProdKeys },
      reason: 'Scheduled renewal plan transition automatically activated',
      adminUid: 'system',
      adminEmail: 'system@incorrupt.internal',
    });

    return { promotedSub, revokedProdKeys };
  });

  await createNotification({
    companyId,
    title: 'Scheduled Plan Change Active',
    message: `Your subscription has transitioned to ${pendingPlan.name}.${outcome.revokedProdKeys > 0 ? ' Production API keys were revoked on transition to Free Sandbox.' : ''}`,
    type: outcome.revokedProdKeys > 0 ? 'warning' : 'info',
  });

  await writeAuditLog({
    companyId,
    actorUid: 'system',
    actorRole: 'system',
    action: 'SCHEDULED_SUBSCRIPTION_PROMOTED',
    resourceType: 'subscription',
    resourceId: String(outcome.promotedSub.id),
    metadata: {
      newPlanId: pendingPlan.id,
      newPlanName: pendingPlan.name,
      revokedProdKeys: outcome.revokedProdKeys,
    },
  });

  return { subscription: outcome.promotedSub, plan: pendingPlan, promoted: true };
}
