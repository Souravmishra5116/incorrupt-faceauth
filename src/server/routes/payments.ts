import { Router } from 'express';
import { eq, desc, and } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  plans,
  paymentMethods,
  payments,
  subscriptions,
  licenses,
  companies,
  subscriptionChangeHistory,
} from '../../db/schema.ts';
import {
  requireAuth,
  requireCompanyContext,
  requireSuperAdmin,
  type AuthRequest,
} from '../middleware/auth.ts';
import { createNotification, writeAuditLog } from '../services/auditService.ts';
import { promotePendingSubscriptionIfDue } from '../services/subscriptionLifecycle.ts';

export const paymentsRouter = Router();

function computeCycleExpiration(billingCycle: string): Date | null {
  const now = new Date();
  const d = new Date(now);
  switch (billingCycle) {
    case 'monthly':
      d.setMonth(d.getMonth() + 1);
      return d;
    case 'quarterly':
      d.setMonth(d.getMonth() + 3);
      return d;
    case 'half_yearly':
      d.setMonth(d.getMonth() + 6);
      return d;
    case 'yearly':
      d.setFullYear(d.getFullYear() + 1);
      return d;
    case 'lifetime':
    case 'free':
    default:
      return null;
  }
}

// Public catalog endpoints
paymentsRouter.get('/plans', async (_req, res) => {
  try {
    const rows = await db
      .select()
      .from(plans)
      .where(and(eq(plans.isActive, true), eq(plans.status, 'active')))
      .orderBy(plans.priceCents);
    res.json({ plans: rows });
  } catch (err) {
    console.error('Get plans error:', err);
    res.status(500).json({ error: 'Failed to load plans' });
  }
});

paymentsRouter.get('/payment-methods', async (_req, res) => {
  try {
    const rows = await db.select().from(paymentMethods).where(eq(paymentMethods.enabled, true));
    res.json({ paymentMethods: rows });
  } catch (err) {
    console.error('Get payment methods error:', err);
    res.status(500).json({ error: 'Failed to load payment methods' });
  }
});

// Client subscription & manual payment routes
paymentsRouter.get('/portal/subscriptions', requireAuth, requireCompanyContext, async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    await promotePendingSubscriptionIfDue(companyId);
    const rows = await db
      .select({ subscription: subscriptions, plan: plans })
      .from(subscriptions)
      .innerJoin(plans, eq(subscriptions.planId, plans.id))
      .where(eq(subscriptions.companyId, companyId))
      .orderBy(desc(subscriptions.createdAt));

    res.json({
      subscriptions: rows.map((r) => ({ ...r.subscription, plan: r.plan })),
    });
  } catch (err) {
    console.error('Portal subscriptions error:', err);
    res.status(500).json({ error: 'Failed to fetch subscriptions' });
  }
});

paymentsRouter.get('/portal/payments', requireAuth, requireCompanyContext, async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const rows = await db
      .select({
        payment: payments,
        planName: plans.name,
        methodLabel: paymentMethods.label,
      })
      .from(payments)
      .innerJoin(plans, eq(payments.planId, plans.id))
      .innerJoin(paymentMethods, eq(payments.paymentMethodId, paymentMethods.id))
      .where(eq(payments.companyId, companyId))
      .orderBy(desc(payments.createdAt));

    res.json({
      payments: rows.map((r) => ({
        ...r.payment,
        planName: r.planName,
        methodLabel: r.methodLabel,
      })),
    });
  } catch (err) {
    console.error('Portal payments error:', err);
    res.status(500).json({ error: 'Failed to load payment history' });
  }
});

paymentsRouter.post('/portal/payments', requireAuth, requireCompanyContext, async (req: AuthRequest, res) => {
  try {
    const company = req.companyContext!.company;
    const { planId, paymentMethodId, transactionRef, screenshotData } = req.body as {
      planId?: number;
      paymentMethodId?: number;
      transactionRef?: string;
      screenshotData?: string;
    };

    if (!planId || !paymentMethodId || !transactionRef || !screenshotData) {
      return res.status(400).json({
        error: 'Plan, payment method, transaction reference, and receipt screenshot are required.',
      });
    }

    const cleanRef = transactionRef.trim();
    if (cleanRef.length < 6 || cleanRef.length > 128) {
      return res.status(400).json({ error: 'Transaction reference must be 6–128 characters.' });
    }

    if (!screenshotData.startsWith('data:image/') || screenshotData.length > 4_000_000) {
      return res.status(400).json({
        error: 'Invalid screenshot format or size exceeds 3MB.',
      });
    }

    const [planRows, methodRows, dupRows] = await Promise.all([
      db
        .select()
        .from(plans)
        .where(and(eq(plans.id, Number(planId)), eq(plans.isActive, true), eq(plans.status, 'active')))
        .limit(1),
      db
        .select()
        .from(paymentMethods)
        .where(and(eq(paymentMethods.id, Number(paymentMethodId)), eq(paymentMethods.enabled, true)))
        .limit(1),
      db.select().from(payments).where(eq(payments.transactionRef, cleanRef)).limit(1),
    ]);

    if (planRows.length === 0) return res.status(404).json({ error: 'Selected plan is unavailable.' });
    if (methodRows.length === 0) return res.status(404).json({ error: 'Selected payment method is disabled.' });
    if (dupRows.length > 0) {
      return res.status(409).json({
        error: 'Duplicate transaction reference detected. This reference has already been submitted.',
      });
    }

    const plan = planRows[0];
    const method = methodRows[0];
    if (plan.priceCents < method.minAmountCents && plan.priceCents > 0) {
      return res.status(400).json({ error: 'Amount is below payment method minimum.' });
    }

    // Never activate subscription on upload! Always require manual Super Admin verification.
    const [created] = await db
      .insert(payments)
      .values({
        companyId: company.id,
        planId: plan.id,
        paymentMethodId: method.id,
        submittedByUserId: req.dbUser!.id,
        amountCents: plan.priceCents,
        currency: plan.currency,
        transactionRef: cleanRef,
        screenshotData,
        status: 'pending',
      })
      .returning();

    await createNotification({
      companyId: company.id,
      title: 'Payment Verification Pending',
      message: `Payment reference ${cleanRef} for ${plan.name} was received and queued for manual verification.`,
      type: 'info',
    });

    await writeAuditLog({
      companyId: company.id,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'MANUAL_PAYMENT_SUBMITTED',
      resourceType: 'payment',
      resourceId: String(created.id),
      metadata: { planId: plan.id, transactionRef: cleanRef, amountCents: plan.priceCents },
      ipAddress: req.ip || '',
    });

    res.status(201).json({ payment: created });
  } catch (err) {
    console.error('Submit manual payment error:', err);
    res.status(500).json({ error: 'Failed to submit manual payment request' });
  }
});

// Super Admin payment review routes
paymentsRouter.get('/admin/payments', requireAuth, requireSuperAdmin, async (req, res) => {
  try {
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';
    const rows = await db
      .select({
        payment: payments,
        companyName: companies.name,
        companySlug: companies.slug,
        planName: plans.name,
        billingCycle: plans.billingCycle,
        methodLabel: paymentMethods.label,
        methodType: paymentMethods.type,
      })
      .from(payments)
      .innerJoin(companies, eq(payments.companyId, companies.id))
      .innerJoin(plans, eq(payments.planId, plans.id))
      .innerJoin(paymentMethods, eq(payments.paymentMethodId, paymentMethods.id))
      .orderBy(desc(payments.createdAt));

    const filtered = statusFilter ? rows.filter((r) => r.payment.status === statusFilter) : rows;

    res.json({
      payments: filtered.map((r) => ({
        ...r.payment,
        companyName: r.companyName,
        companySlug: r.companySlug,
        planName: r.planName,
        billingCycle: r.billingCycle,
        methodLabel: r.methodLabel,
        methodType: r.methodType,
      })),
    });
  } catch (err) {
    console.error('Admin payments list error:', err);
    res.status(500).json({ error: 'Failed to load payment requests' });
  }
});

paymentsRouter.post('/admin/payments/:id/approve', requireAuth, requireSuperAdmin, async (req: AuthRequest, res) => {
  try {
    const paymentId = Number(req.params.id);
    const { adminNotes } = req.body as { adminNotes?: string };

    const result = await db.transaction(async (tx) => {
      const [payment] = await tx.select().from(payments).where(eq(payments.id, paymentId)).limit(1);
      if (!payment) throw new Error('NOT_FOUND');
      if (payment.status !== 'pending') throw new Error('ALREADY_PROCESSED');

      const [plan] = await tx.select().from(plans).where(eq(plans.id, payment.planId)).limit(1);
      if (!plan) throw new Error('PLAN_NOT_FOUND');

      const [updatedPayment] = await tx
        .update(payments)
        .set({
          status: 'approved',
          adminNotes: (adminNotes || 'Verified and settled').trim(),
          reviewedByUid: req.dbUser!.uid,
          reviewedAt: new Date(),
        })
        .where(eq(payments.id, paymentId))
        .returning();

      // Snapshot prior active subscription if any, and close prior active/pending subscriptions
      const [prevSub] = await tx
        .select({ sub: subscriptions, planName: plans.name })
        .from(subscriptions)
        .innerJoin(plans, eq(subscriptions.planId, plans.id))
        .where(and(eq(subscriptions.companyId, payment.companyId), eq(subscriptions.status, 'active')))
        .orderBy(desc(subscriptions.createdAt))
        .limit(1);

      await tx
        .update(subscriptions)
        .set({ status: 'expired', updatedAt: new Date() })
        .where(and(eq(subscriptions.companyId, payment.companyId), eq(subscriptions.status, 'active')));

      await tx
        .update(subscriptions)
        .set({ status: 'cancelled', updatedAt: new Date() })
        .where(and(eq(subscriptions.companyId, payment.companyId), eq(subscriptions.status, 'pending')));

      const expiresAt = computeCycleExpiration(plan.billingCycle);
      const [newSub] = await tx
        .insert(subscriptions)
        .values({
          companyId: payment.companyId,
          planId: plan.id,
          status: 'active',
          assignedByUid: req.dbUser!.uid,
          adminNotes: (adminNotes || 'Activated via approved manual payment').trim(),
          startsAt: new Date(),
          expiresAt,
        })
        .returning();

      const newTier =
        plan.billingCycle === 'free'
          ? 'free'
          : plan.billingCycle === 'enterprise'
            ? 'enterprise'
            : 'paid';

      await tx
        .update(licenses)
        .set({
          subscriptionId: newSub.id,
          tier: newTier,
          status: 'active',
          allowedPlatforms: plan.allowedPlatforms,
          deviceLimit: plan.deviceLimit,
          apiLimitMonthly: plan.apiLimitMonthly,
          authLimitMonthly: plan.authLimitMonthly,
          enrollmentLimitMonthly: plan.enrollmentLimitMonthly,
          appLimit: plan.appLimit,
          gpsAccess: plan.gpsEnabled,
          livenessAccess: plan.livenessEnabled,
          duplicateDetectionEnabled: plan.duplicateDetectionEnabled,
          voiceInstructionsEnabled: plan.voiceInstructionsEnabled,
          maxTransferCount: plan.transferLimit,
          offlineEntitlementToken: null,
          offlineExpiresAt: null,
          expiresAt,
        })
        .where(eq(licenses.companyId, payment.companyId));

      await tx.insert(subscriptionChangeHistory).values({
        companyId: payment.companyId,
        subscriptionId: newSub.id,
        previousPlanId: prevSub?.sub.planId ?? null,
        previousPlanName: prevSub?.planName ?? 'None',
        newPlanId: plan.id,
        newPlanName: plan.name,
        actionType: 'change',
        applyTiming: 'immediate',
        previousSnapshot: prevSub ? { planId: prevSub.sub.planId, status: prevSub.sub.status } : {},
        newSnapshot: {
          planId: plan.id,
          planName: plan.name,
          status: 'active',
          expiresAt,
        },
        reason: `Manual payment ${payment.transactionRef} approved`,
        adminUid: req.dbUser!.uid,
        adminEmail: req.dbUser!.email,
      });

      return { updatedPayment, newSub, plan };
    });

    await createNotification({
      companyId: result.updatedPayment.companyId,
      title: 'Subscription Activated',
      message: `Your payment (${result.updatedPayment.transactionRef}) for ${result.plan.name} has been verified. Production credentials and plan entitlements are now active.`,
      type: 'success',
    });

    await writeAuditLog({
      companyId: result.updatedPayment.companyId,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'PAYMENT_APPROVED',
      resourceType: 'payment',
      resourceId: String(paymentId),
      metadata: { planId: result.plan.id, subscriptionId: result.newSub.id },
      ipAddress: req.ip || '',
    });

    res.json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg === 'NOT_FOUND') return res.status(404).json({ error: 'Payment not found' });
    if (msg === 'ALREADY_PROCESSED') return res.status(409).json({ error: 'Payment already reviewed' });
    console.error('Approve payment error:', err);
    res.status(500).json({ error: 'Failed to approve payment' });
  }
});

paymentsRouter.post('/admin/payments/:id/reject', requireAuth, requireSuperAdmin, async (req: AuthRequest, res) => {
  try {
    const paymentId = Number(req.params.id);
    const { rejectionReason, adminNotes } = req.body as {
      rejectionReason?: string;
      adminNotes?: string;
    };

    if (!rejectionReason || rejectionReason.trim().length < 3) {
      return res.status(400).json({ error: 'Rejection reason is required.' });
    }

    const [payment] = await db.select().from(payments).where(eq(payments.id, paymentId)).limit(1);
    if (!payment) return res.status(404).json({ error: 'Payment not found' });
    if (payment.status !== 'pending') return res.status(409).json({ error: 'Payment already reviewed' });

    const [updated] = await db
      .update(payments)
      .set({
        status: 'rejected',
        rejectionReason: rejectionReason.trim(),
        adminNotes: (adminNotes || '').trim(),
        reviewedByUid: req.dbUser!.uid,
        reviewedAt: new Date(),
      })
      .where(eq(payments.id, paymentId))
      .returning();

    await createNotification({
      companyId: payment.companyId,
      title: 'Payment Request Rejected',
      message: `Payment reference ${payment.transactionRef} was rejected: ${rejectionReason.trim()}`,
      type: 'alert',
    });

    await writeAuditLog({
      companyId: payment.companyId,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'PAYMENT_REJECTED',
      resourceType: 'payment',
      resourceId: String(paymentId),
      metadata: { rejectionReason: rejectionReason.trim() },
      ipAddress: req.ip || '',
    });

    res.json({ payment: updated });
  } catch (err) {
    console.error('Reject payment error:', err);
    res.status(500).json({ error: 'Failed to reject payment' });
  }
});

paymentsRouter.post('/admin/payments/:id/refund', requireAuth, requireSuperAdmin, async (req: AuthRequest, res) => {
  try {
    const paymentId = Number(req.params.id);
    const { refundStatus, adminNotes } = req.body as {
      refundStatus?: 'none' | 'requested' | 'refunded';
      adminNotes?: string;
    };

    const [updated] = await db
      .update(payments)
      .set({
        refundStatus: refundStatus || 'refunded',
        status: refundStatus === 'refunded' ? 'refunded' : undefined,
        adminNotes: adminNotes ? adminNotes.trim() : undefined,
      })
      .where(eq(payments.id, paymentId))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Payment not found' });

    await writeAuditLog({
      companyId: updated.companyId,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'PAYMENT_REFUND_UPDATED',
      resourceType: 'payment',
      resourceId: String(paymentId),
      metadata: { refundStatus: updated.refundStatus },
      ipAddress: req.ip || '',
    });

    res.json({ payment: updated });
  } catch (err) {
    console.error('Refund update error:', err);
    res.status(500).json({ error: 'Failed to update refund status' });
  }
});
