import { Router } from 'express';
import { eq, and, desc, count, inArray, or } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  companies,
  companyMembers,
  users,
  plans,
  subscriptions,
  payments,
  paymentMethods,
  licenses,
  applications,
  applicationPlatforms,
  applicationTransferLogs,
  apiKeys,
  devices,
  faceTemplates,
  authSessions,
  usageRecords,
  auditLogs,
  platformSettings,
  sdkVersions,
  duplicateDetectionEvents,
  verificationDeletionRequests,
  deletionAuditLogs,
  securityEvents,
  platformCompanyProfile,
  websiteEnquiries,
  clientProfileUpdateLogs,
  accountStatusHistory,
  companyDeletionHistory,
  subscriptionChangeHistory,
  planChangeHistory,
  termsAcceptanceRecords,
  demoVerificationRecords,
  demoVerificationAttempts,
  demoDeletionLogs,
} from '../../db/schema.ts';
import { DEFAULT_TESTING_LAB_CONFIG } from '../../db/seed.ts';
import { requireAuth, requireSuperAdmin, type AuthRequest } from '../middleware/auth.ts';
import {
  createNotification,
  recordSecurityEvent,
  writeAuditLog,
} from '../services/auditService.ts';

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export const adminRouter = Router();

adminRouter.use(requireAuth, requireSuperAdmin);

adminRouter.get('/stats', async (_req, res) => {
  try {
    const [
      allCompanies,
      allUsers,
      allPlans,
      allApps,
      allSubs,
      allPayments,
      allLicenses,
      allUsage,
      allDevices,
      allTemplates,
      allDupAlerts,
      allDelReqs,
      allTransfers,
      allEnquiries,
      recentAuths,
      allDemoRecords,
      allDemoAttempts,
    ] = await Promise.all([
      db.select().from(companies),
      db.select().from(users),
      db.select().from(plans),
      db.select().from(applications),
      db.select().from(subscriptions),
      db.select().from(payments),
      db.select().from(licenses),
      db.select().from(usageRecords),
      db.select().from(devices),
      db.select({ c: count() }).from(faceTemplates),
      db.select().from(duplicateDetectionEvents),
      db.select().from(verificationDeletionRequests),
      db.select().from(applicationTransferLogs),
      db.select().from(websiteEnquiries),
      db.select().from(authSessions).orderBy(desc(authSessions.createdAt)).limit(200),
      db.select({
        id: demoVerificationRecords.id,
        status: demoVerificationRecords.status,
        verifiedAt: demoVerificationRecords.verifiedAt,
      }).from(demoVerificationRecords),
      db.select({
        id: demoVerificationAttempts.id,
        outcome: demoVerificationAttempts.outcome,
        createdAt: demoVerificationAttempts.createdAt,
      }).from(demoVerificationAttempts),
    ]);

    const activeClients = allCompanies.filter((c) => c.status === 'active').length;
    const suspendedAccounts = allCompanies.filter((c) => c.status === 'suspended').length;
    const blockedAccounts = allCompanies.filter((c) => c.status === 'blocked').length;
    const deletedAccounts = allCompanies.filter((c) => c.status === 'deleted').length;
    const suspendedClients = suspendedAccounts + blockedAccounts;
    const clientUsers = allUsers.filter((u) => u.role !== 'super_admin');
    const approvedPaymentsList = allPayments.filter((p) => p.status === 'approved');
    const totalRevenueCents = approvedPaymentsList.reduce((acc, p) => acc + p.amountCents, 0);
    const pendingPayments = allPayments.filter((p) => p.status === 'pending').length;
    const activeSubs = allSubs.filter(
      (s) => s.status === 'active' && (!s.expiresAt || new Date(s.expiresAt) >= new Date())
    ).length;
    const expiredSubs = allSubs.filter(
      (s) => s.status === 'expired' || (s.status === 'active' && s.expiresAt && new Date(s.expiresAt) < new Date())
    ).length;
    const totalApiRequests = allUsage.reduce((acc, u) => acc + u.apiCalls, 0);
    const totalAuthSuccess = allUsage.reduce((acc, u) => acc + u.authSuccessCount, 0);
    const totalAuthFail = allUsage.reduce((acc, u) => acc + u.authFailCount, 0);
    const totalEnrollments =
      Number(allTemplates[0]?.c ?? 0) || allUsage.reduce((acc, u) => acc + u.enrollCount, 0);

    const activePlans = allPlans.filter((p) => p.status === 'active' && p.isActive).length;
    const inactivePlans = allPlans.filter((p) => p.status === 'inactive' || (!p.isActive && p.status !== 'archived')).length;
    const archivedPlans = allPlans.filter((p) => p.status === 'archived').length;
    const newEnquiries = allEnquiries.filter((e) => e.status === 'new').length;

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const demoStats = {
      totalDemoAttempts: allDemoAttempts.length,
      activeDemoRecords: allDemoRecords.filter((r) => r.status === 'active').length,
      deletedDemoRecords: allDemoRecords.filter((r) => r.status === 'deleted').length,
      blockedRepeatAttempts: allDemoAttempts.filter((a) => a.outcome === 'blocked_already_verified').length,
      todayDemoVerifications: allDemoRecords.filter(
        (r) => r.verifiedAt && new Date(r.verifiedAt) >= todayStart
      ).length,
      failedDemoAttempts: allDemoAttempts.filter(
        (a) =>
          a.outcome === 'rejected_quality' ||
          a.outcome === 'rejected_liveness' ||
          a.outcome === 'rejected_consent' ||
          a.outcome === 'error'
      ).length,
    };

    res.json({
      stats: {
        totalCompanies: allCompanies.filter((c) => c.status !== 'deleted').length,
        totalCompaniesIncludingDeleted: allCompanies.length,
        totalClients: clientUsers.filter((u) => u.status !== 'deleted').length,
        activeClients,
        suspendedClients,
        suspendedAccounts,
        blockedAccounts,
        deletedAccounts,
        totalPlans: allPlans.length,
        activePlans,
        inactivePlans,
        archivedPlans,
        newEnquiries,
        totalEnquiries: allEnquiries.length,
        totalApplications: allApps.length,
        activeBoundApplications: allApps.filter((a) => a.isActiveBinding && a.status === 'active').length,
        totalRevenueCents,
        pendingPayments,
        approvedPayments: approvedPaymentsList.length,
        activeSubscriptions: activeSubs,
        expiredSubscriptions: expiredSubs,
        totalApiRequests,
        authSuccessCount: totalAuthSuccess,
        authFailCount: totalAuthFail,
        totalEnrollments,
        duplicateAlertsCount: allDupAlerts.length,
        openDuplicateAlerts: allDupAlerts.filter((d) => d.reviewStatus === 'open').length,
        pendingDeletionRequests: allDelReqs.filter(
          (r) => r.status === 'pending' || r.status === 'under_review'
        ).length,
        totalDeletionRequests: allDelReqs.length,
        activeDevices: allDevices.filter((d) => !d.isBlocked).length,
        totalDevices: allDevices.length,
        pendingTransfers: allTransfers.filter((t) => t.status === 'pending_approval').length,
        totalTransfers: allTransfers.length,
        activeLicenses: allLicenses.filter((l) => l.status === 'active').length,
        expiredLicenses: allLicenses.filter((l) => l.status === 'expired').length,
        revokedLicenses: allLicenses.filter((l) => l.status === 'revoked').length,
        totalLicenses: allLicenses.length,
        demoStats,
      },
      recentAuthCount: recentAuths.length,
    });
  } catch (err) {
    console.error('Admin stats error:', err);
    res.status(500).json({ error: 'Failed to load admin statistics' });
  }
});

adminRouter.get('/companies', async (req, res) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
    const planFilter = typeof req.query.planId === 'string' ? req.query.planId : 'all';
    const sortBy = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'createdAt';
    const sortOrder = req.query.sortOrder === 'asc' ? 'asc' : 'desc';
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(200, Math.max(1, Number(req.query.pageSize || 100)));

    const [
      companyRows,
      userRows,
      memberRows,
      appRows,
      licRows,
      subRows,
      planRows,
      keyRows,
      usageRows,
    ] = await Promise.all([
      db.select().from(companies).orderBy(desc(companies.createdAt)),
      db.select().from(users),
      db.select().from(companyMembers),
      db.select().from(applications),
      db.select().from(licenses),
      db.select().from(subscriptions).orderBy(desc(subscriptions.createdAt)),
      db.select().from(plans),
      db.select({
        id: apiKeys.id,
        companyId: apiKeys.companyId,
        environment: apiKeys.environment,
        status: apiKeys.status,
        keyPrefix: apiKeys.keyPrefix,
        lastUsedAt: apiKeys.lastUsedAt,
      }).from(apiKeys),
      db.select().from(usageRecords),
    ]);

    const userByUid = new Map(userRows.map((u) => [u.uid, u]));
    const userById = new Map(userRows.map((u) => [u.id, u]));
    const planMap = new Map(planRows.map((p) => [p.id, p]));

    let enriched = companyRows.map((c) => {
      const ownerMember = memberRows.find((m) => m.companyId === c.id && m.role === 'owner');
      const ownerUser =
        userByUid.get(c.ownerUid) || (ownerMember ? userById.get(ownerMember.userId) : undefined);

      const apps = appRows.filter((a) => a.companyId === c.id);
      const boundApp = apps.find((a) => a.isActiveBinding && a.status === 'active') || apps[0] || null;
      const lic = licRows.find((l) => l.companyId === c.id) || null;

      const compSubs = subRows.filter((s) => s.companyId === c.id);
      const currentSub =
        compSubs.find((s) => s.status === 'active') ||
        compSubs.find((s) => s.status === 'pending') ||
        compSubs[0] ||
        null;
      const currentPlan = currentSub ? planMap.get(currentSub.planId) || null : null;
      const pendingPlan = currentSub?.pendingPlanId ? planMap.get(currentSub.pendingPlanId) || null : null;

      const compKeys = keyRows.filter((k) => k.companyId === c.id);
      const activeKeys = compKeys.filter((k) => k.status === 'active');
      const apiKeyStatus =
        activeKeys.length > 0
          ? activeKeys.some((k) => k.environment === 'production')
            ? 'active_production'
            : 'active_sandbox'
          : compKeys.length > 0
            ? 'revoked'
            : 'none';

      const apiCalls = usageRows
        .filter((u) => u.companyId === c.id)
        .reduce((sum, u) => sum + u.apiCalls, 0);

      const lastKeyUse = compKeys
        .map((k) => (k.lastUsedAt ? new Date(k.lastUsedAt).getTime() : 0))
        .reduce((a, b) => Math.max(a, b), 0);
      const activityCandidates = [
        c.lastActivityAt ? new Date(c.lastActivityAt).getTime() : 0,
        ownerUser?.lastActivityAt ? new Date(ownerUser.lastActivityAt).getTime() : 0,
        lastKeyUse,
      ];
      const maxActivity = Math.max(...activityCandidates);

      return {
        ...c,
        clientCode: c.clientCode || `CLT-${1000 + c.id}`,
        companyCode: c.companyCode || `CMP-${1000 + c.id}`,
        clientName: c.clientName || ownerUser?.displayName || c.name,
        email: c.contactEmail || ownerUser?.email || c.billingEmail,
        mobileCountryCode: c.mobileCountryCode || ownerUser?.mobileCountryCode || '',
        mobileNumber: c.mobileNumber || ownerUser?.mobileNumber || '',
        registeredApplicationName: c.registeredApplicationName || boundApp?.name || '',
        appCount: apps.length,
        boundAppId: boundApp?.id ?? null,
        boundAppName: boundApp?.name || c.registeredApplicationName || 'None',
        boundAppIdentifier: boundApp?.bundleId || '',
        licenseId: lic?.id ?? null,
        licenseKey: lic?.licenseKey ?? '',
        licenseStatus: lic?.status ?? 'none',
        licenseTier: lic?.tier ?? 'free',
        apiLimitMonthly: lic?.apiLimitMonthly ?? 0,
        authLimitMonthly: lic?.authLimitMonthly ?? 0,
        enrollmentLimitMonthly: lic?.enrollmentLimitMonthly ?? 0,
        deviceLimit: lic?.deviceLimit ?? 0,
        appLimit: lic?.appLimit ?? 1,
        gpsAccess: lic?.gpsAccess ?? true,
        livenessAccess: lic?.livenessAccess ?? true,
        duplicateDetectionEnabled: lic?.duplicateDetectionEnabled ?? true,
        voiceInstructionsEnabled: lic?.voiceInstructionsEnabled ?? true,
        allowedPlatforms: lic?.allowedPlatforms ?? [],
        transferCount: lic?.transferCount ?? 0,
        maxTransferCount: lic?.maxTransferCount ?? 5,
        subscriptionId: currentSub?.id ?? null,
        planId: currentPlan?.id ?? null,
        activePlanName: currentPlan?.name || 'None',
        subscriptionStatus: currentSub?.status || 'none',
        subscriptionStartsAt: currentSub?.startsAt ?? null,
        subscriptionExpiresAt: currentSub?.expiresAt ?? null,
        customPriceCents: currentSub?.customPriceCents ?? null,
        pendingPlanId: currentSub?.pendingPlanId ?? null,
        pendingPlanName: pendingPlan?.name ?? null,
        pendingChangeEffectiveAt: currentSub?.pendingChangeEffectiveAt ?? null,
        apiKeyStatus,
        activeApiKeyCount: activeKeys.length,
        totalApiKeyCount: compKeys.length,
        lastLoginAt: ownerUser?.lastLoginAt ?? null,
        lastActivityAt: maxActivity > 0 ? new Date(maxActivity).toISOString() : null,
        totalApiCalls: apiCalls,
      };
    });

    if (statusFilter !== 'all') {
      enriched = enriched.filter((c) => c.status === statusFilter);
    }
    if (planFilter !== 'all') {
      enriched = enriched.filter((c) => String(c.planId || '') === planFilter);
    }
    if (search) {
      enriched = enriched.filter(
        (c) =>
          c.clientName.toLowerCase().includes(search) ||
          c.name.toLowerCase().includes(search) ||
          c.email.toLowerCase().includes(search) ||
          c.billingEmail.toLowerCase().includes(search) ||
          `${c.mobileCountryCode}${c.mobileNumber}`.toLowerCase().includes(search) ||
          c.clientCode.toLowerCase().includes(search) ||
          c.companyCode.toLowerCase().includes(search) ||
          c.boundAppName.toLowerCase().includes(search)
      );
    }

    enriched.sort((a, b) => {
      const dir = sortOrder === 'asc' ? 1 : -1;
      if (sortBy === 'name') return a.name.localeCompare(b.name) * dir;
      if (sortBy === 'clientName') return a.clientName.localeCompare(b.clientName) * dir;
      if (sortBy === 'status') return a.status.localeCompare(b.status) * dir;
      if (sortBy === 'lastActivityAt') {
        return (
          ((a.lastActivityAt ? new Date(a.lastActivityAt).getTime() : 0) -
            (b.lastActivityAt ? new Date(b.lastActivityAt).getTime() : 0)) *
          dir
        );
      }
      return (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * dir;
    });

    const total = enriched.length;
    const startIdx = (page - 1) * pageSize;
    const paginated = req.query.page || req.query.pageSize ? enriched.slice(startIdx, startIdx + pageSize) : enriched;

    res.json({
      companies: paginated,
      pagination: {
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    });
  } catch (err) {
    console.error('Admin list companies error:', err);
    res.status(500).json({ error: 'Failed to load companies' });
  }
});

// Complete single client/company inspection drawer data
adminRouter.get('/companies/:id/details', async (req, res) => {
  try {
    const companyId = Number(req.params.id);
    const [company] = await db.select().from(companies).where(eq(companies.id, companyId)).limit(1);
    if (!company) return res.status(404).json({ error: 'Company not found' });

    const [
      ownerUsers,
      subRows,
      licRows,
      appRows,
      platformRows,
      keyRows,
      paymentRows,
      sessionRows,
      profileLogs,
      statusLogs,
      subHistory,
      termsLogs,
      transferRows,
      recentAudits,
    ] = await Promise.all([
      db.select().from(users).where(eq(users.uid, company.ownerUid)).limit(1),
      db
        .select({ sub: subscriptions, plan: plans })
        .from(subscriptions)
        .innerJoin(plans, eq(subscriptions.planId, plans.id))
        .where(eq(subscriptions.companyId, companyId))
        .orderBy(desc(subscriptions.createdAt)),
      db.select().from(licenses).where(eq(licenses.companyId, companyId)),
      db.select().from(applications).where(eq(applications.companyId, companyId)).orderBy(desc(applications.isActiveBinding)),
      db.select().from(applicationPlatforms).where(eq(applicationPlatforms.companyId, companyId)),
      db
        .select({
          id: apiKeys.id,
          companyId: apiKeys.companyId,
          appId: apiKeys.appId,
          name: apiKeys.name,
          environment: apiKeys.environment,
          keyPrefix: apiKeys.keyPrefix,
          status: apiKeys.status,
          lastUsedAt: apiKeys.lastUsedAt,
          expiresAt: apiKeys.expiresAt,
          revokedAt: apiKeys.revokedAt,
          createdAt: apiKeys.createdAt,
        })
        .from(apiKeys)
        .where(eq(apiKeys.companyId, companyId))
        .orderBy(desc(apiKeys.createdAt)),
      db
        .select({
          payment: payments,
          planName: plans.name,
          methodLabel: paymentMethods.label,
        })
        .from(payments)
        .innerJoin(plans, eq(payments.planId, plans.id))
        .innerJoin(paymentMethods, eq(payments.paymentMethodId, paymentMethods.id))
        .where(eq(payments.companyId, companyId))
        .orderBy(desc(payments.createdAt)),
      db
        .select()
        .from(authSessions)
        .where(eq(authSessions.companyId, companyId))
        .orderBy(desc(authSessions.createdAt))
        .limit(50),
      db
        .select()
        .from(clientProfileUpdateLogs)
        .where(eq(clientProfileUpdateLogs.companyId, companyId))
        .orderBy(desc(clientProfileUpdateLogs.createdAt))
        .limit(50),
      db
        .select()
        .from(accountStatusHistory)
        .where(eq(accountStatusHistory.companyId, companyId))
        .orderBy(desc(accountStatusHistory.createdAt))
        .limit(50),
      db
        .select()
        .from(subscriptionChangeHistory)
        .where(eq(subscriptionChangeHistory.companyId, companyId))
        .orderBy(desc(subscriptionChangeHistory.createdAt))
        .limit(50),
      db
        .select()
        .from(termsAcceptanceRecords)
        .where(eq(termsAcceptanceRecords.companyId, companyId))
        .orderBy(desc(termsAcceptanceRecords.acceptedAt)),
      db
        .select()
        .from(applicationTransferLogs)
        .where(eq(applicationTransferLogs.companyId, companyId))
        .orderBy(desc(applicationTransferLogs.createdAt)),
      db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.companyId, companyId))
        .orderBy(desc(auditLogs.createdAt))
        .limit(50),
    ]);

    const ownerUser = ownerUsers[0];
    res.json({
      company: {
        ...company,
        clientCode: company.clientCode || `CLT-${1000 + company.id}`,
        companyCode: company.companyCode || `CMP-${1000 + company.id}`,
      },
      ownerUser: ownerUser
        ? {
            id: ownerUser.id,
            uid: ownerUser.uid,
            email: ownerUser.email,
            displayName: ownerUser.displayName,
            status: ownerUser.status,
            lastLoginAt: ownerUser.lastLoginAt,
            lastActivityAt: ownerUser.lastActivityAt,
          }
        : null,
      subscriptions: subRows.map((s) => ({ ...s.sub, plan: s.plan })),
      license: licRows[0] || null,
      applications: appRows.map((a) => ({
        ...a,
        registeredPlatforms: platformRows.filter((p) => p.appId === a.id),
      })),
      apiKeys: keyRows,
      payments: paymentRows.map((p) => ({
        ...p.payment,
        planName: p.planName,
        methodLabel: p.methodLabel,
      })),
      recentSessions: sessionRows,
      profileUpdateLogs: profileLogs,
      statusHistory: statusLogs,
      subscriptionHistory: subHistory,
      termsRecords: termsLogs,
      transfers: transferRows,
      recentAuditLogs: recentAudits,
    });
  } catch (err) {
    console.error('Admin company details error:', err);
    res.status(500).json({ error: 'Failed to load client details' });
  }
});

adminRouter.post('/companies', async (req: AuthRequest, res) => {
  try {
    const { name, clientName, applicationName, billingEmail, website, country, mobileCountryCode, mobileNumber, gstNumber } =
      req.body as {
        name?: string;
        clientName?: string;
        applicationName?: string;
        billingEmail?: string;
        website?: string;
        country?: string;
        mobileCountryCode?: string;
        mobileNumber?: string;
        gstNumber?: string;
      };
    if (!name || !billingEmail) {
      return res.status(400).json({ error: 'Company name and billing email are required.' });
    }
    const cleanGst = (gstNumber || '').trim().toUpperCase();
    if (cleanGst && !GSTIN_REGEX.test(cleanGst)) {
      return res.status(400).json({ error: 'Invalid GSTIN format.' });
    }
    const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
    const [inserted] = await db
      .insert(companies)
      .values({
        name: name.trim(),
        clientName: (clientName || name).trim(),
        registeredApplicationName: (applicationName || `${name.trim()} FaceAuth App`).trim(),
        slug,
        billingEmail: billingEmail.trim(),
        contactEmail: billingEmail.trim(),
        website: (website || '').trim(),
        country: (country || 'Global').trim(),
        mobileCountryCode: (mobileCountryCode || '').trim(),
        mobileNumber: (mobileNumber || '').replace(/\D/g, ''),
        gstNumber: cleanGst,
        ownerUid: req.dbUser!.uid,
      })
      .returning();

    const [created] = await db
      .update(companies)
      .set({
        clientCode: `CLT-${1000 + inserted.id}`,
        companyCode: `CMP-${1000 + inserted.id}`,
      })
      .where(eq(companies.id, inserted.id))
      .returning();

    await writeAuditLog({
      companyId: created.id,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'ADMIN_COMPANY_CREATED',
      resourceType: 'company',
      resourceId: String(created.id),
      ipAddress: req.ip || '',
    });

    res.status(201).json({ company: created });
  } catch (err) {
    console.error('Admin create company error:', err);
    res.status(500).json({ error: 'Failed to create company' });
  }
});

// Edit / Update Client & Company Registration Information with field-level diff log
adminRouter.patch('/companies/:id/details', async (req: AuthRequest, res) => {
  try {
    const companyId = Number(req.params.id);
    const {
      clientName,
      companyName,
      name,
      registeredApplicationName,
      applicationName,
      contactEmail,
      billingEmail,
      mobileCountryCode,
      mobileNumber,
      country,
      gstNumber,
      website,
      retentionDays,
      changeReason,
    } = req.body as Record<string, unknown>;

    const [existing] = await db.select().from(companies).where(eq(companies.id, companyId)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Company not found' });

    const nextGst =
      gstNumber !== undefined ? String(gstNumber || '').trim().toUpperCase() : existing.gstNumber;
    if (nextGst && !GSTIN_REGEX.test(nextGst)) {
      return res.status(400).json({
        error: 'Invalid GST Number format. Leave empty if not provided, or enter a valid 15-character GSTIN.',
      });
    }

    const nextEmail =
      typeof contactEmail === 'string' && contactEmail.trim()
        ? contactEmail.trim()
        : existing.contactEmail || existing.billingEmail;
    if (nextEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
      return res.status(400).json({ error: 'Invalid contact email format.' });
    }

    const nextCompanyName =
      typeof (companyName ?? name) === 'string' && String(companyName ?? name).trim().length >= 2
        ? String(companyName ?? name).trim()
        : existing.name;
    const nextClientName =
      typeof clientName === 'string' && clientName.trim()
        ? clientName.trim()
        : existing.clientName;
    const nextAppName =
      typeof (registeredApplicationName ?? applicationName) === 'string' &&
      String(registeredApplicationName ?? applicationName).trim()
        ? String(registeredApplicationName ?? applicationName).trim()
        : existing.registeredApplicationName;
    const nextCountryCode =
      typeof mobileCountryCode === 'string' ? mobileCountryCode.trim() : existing.mobileCountryCode;
    const nextMobile =
      typeof mobileNumber === 'string' ? mobileNumber.replace(/\D/g, '').trim() : existing.mobileNumber;
    const nextCountry = typeof country === 'string' && country.trim() ? country.trim() : existing.country;
    const nextBillingEmail =
      typeof billingEmail === 'string' && billingEmail.trim() ? billingEmail.trim() : existing.billingEmail;
    const nextWebsite = typeof website === 'string' ? website.trim() : existing.website;
    const nextRetention =
      typeof retentionDays === 'number' && retentionDays >= 1
        ? Math.floor(retentionDays)
        : existing.retentionDays;

    const trackedFields: Array<{ field: string; prev: string; next: string }> = [
      { field: 'clientName', prev: existing.clientName, next: nextClientName },
      { field: 'companyName', prev: existing.name, next: nextCompanyName },
      { field: 'registeredApplicationName', prev: existing.registeredApplicationName, next: nextAppName },
      { field: 'contactEmail', prev: existing.contactEmail, next: nextEmail },
      { field: 'billingEmail', prev: existing.billingEmail, next: nextBillingEmail },
      { field: 'mobileCountryCode', prev: existing.mobileCountryCode, next: nextCountryCode },
      { field: 'mobileNumber', prev: existing.mobileNumber, next: nextMobile },
      { field: 'country', prev: existing.country, next: nextCountry },
      { field: 'gstNumber', prev: existing.gstNumber, next: nextGst },
      { field: 'website', prev: existing.website, next: nextWebsite },
      { field: 'retentionDays', prev: String(existing.retentionDays), next: String(nextRetention) },
    ].filter((f) => f.prev !== f.next);

    const updated = await db.transaction(async (tx) => {
      const now = new Date();
      const [updComp] = await tx
        .update(companies)
        .set({
          name: nextCompanyName,
          clientName: nextClientName,
          registeredApplicationName: nextAppName,
          contactEmail: nextEmail,
          billingEmail: nextBillingEmail,
          mobileCountryCode: nextCountryCode,
          mobileNumber: nextMobile,
          country: nextCountry,
          gstNumber: nextGst,
          website: nextWebsite,
          retentionDays: nextRetention,
          updatedAt: now,
        })
        .where(eq(companies.id, companyId))
        .returning();

      // Sync non-auth profile fields on owner user while preserving verified Google UID & Google auth email
      const [ownerUser] = await tx.select().from(users).where(eq(users.uid, existing.ownerUid)).limit(1);
      if (ownerUser) {
        await tx
          .update(users)
          .set({
            displayName: nextClientName || ownerUser.displayName,
            mobileCountryCode: nextCountryCode || ownerUser.mobileCountryCode,
            mobileNumber: nextMobile || ownerUser.mobileNumber,
            country: nextCountry || ownerUser.country,
            updatedAt: now,
          })
          .where(eq(users.id, ownerUser.id));
      }

      if (nextAppName && nextAppName !== existing.registeredApplicationName) {
        await tx
          .update(applications)
          .set({ name: nextAppName, updatedAt: now })
          .where(and(eq(applications.companyId, companyId), eq(applications.isActiveBinding, true)));
      }

      if (trackedFields.length > 0) {
        await tx.insert(clientProfileUpdateLogs).values(
          trackedFields.map((tf) => ({
            companyId,
            userId: ownerUser?.id ?? null,
            fieldName: tf.field,
            previousValue: tf.prev,
            newValue: tf.next,
            adminUid: req.dbUser!.uid,
            adminEmail: req.dbUser!.email,
            changeReason: typeof changeReason === 'string' ? changeReason.trim() : 'Owner profile update',
          }))
        );
      }

      return updComp;
    });

    await writeAuditLog({
      companyId,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'ADMIN_CLIENT_DETAILS_UPDATED',
      resourceType: 'company',
      resourceId: String(companyId),
      metadata: {
        updatedFields: trackedFields.map((f) => f.field),
        reason: typeof changeReason === 'string' ? changeReason.trim() : '',
      },
      ipAddress: req.ip || '',
    });

    res.json({ company: updated, updatedFields: trackedFields });
  } catch (err) {
    console.error('Admin update company details error:', err);
    res.status(500).json({ error: 'Failed to update client registration details' });
  }
});

adminRouter.patch('/companies/:id', async (req: AuthRequest, res) => {
  try {
    const companyId = Number(req.params.id);
    const { name, billingEmail, website, country, status, retentionDays } = req.body as Record<
      string,
      unknown
    >;

    const [existing] = await db.select().from(companies).where(eq(companies.id, companyId)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Company not found' });

    const [updated] = await db
      .update(companies)
      .set({
        name: typeof name === 'string' && name.trim() ? name.trim() : existing.name,
        billingEmail:
          typeof billingEmail === 'string' && billingEmail.trim()
            ? billingEmail.trim()
            : existing.billingEmail,
        website: typeof website === 'string' ? website.trim() : existing.website,
        country: typeof country === 'string' ? country.trim() : existing.country,
        status:
          status === 'active' || status === 'suspended' || status === 'blocked'
            ? status
            : existing.status,
        retentionDays:
          typeof retentionDays === 'number' && retentionDays >= 1
            ? Math.floor(retentionDays)
            : existing.retentionDays,
        updatedAt: new Date(),
      })
      .where(eq(companies.id, companyId))
      .returning();

    await writeAuditLog({
      companyId,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'ADMIN_COMPANY_UPDATED',
      resourceType: 'company',
      resourceId: String(companyId),
      metadata: { status: updated.status },
      ipAddress: req.ip || '',
    });

    res.json({ company: updated });
  } catch (err) {
    console.error('Admin update company error:', err);
    res.status(500).json({ error: 'Failed to update company' });
  }
});

// Account Lifecycle Controls: Activate, Suspend, Block, Unblock
adminRouter.post('/companies/:id/status', async (req: AuthRequest, res) => {
  try {
    const companyId = Number(req.params.id);
    const { action, reason } = req.body as {
      action?: 'activate' | 'suspend' | 'block' | 'unblock';
      reason?: string;
    };

    if (!action || !['activate', 'suspend', 'block', 'unblock'].includes(action)) {
      return res.status(400).json({ error: 'Valid action (activate, suspend, block, unblock) is required.' });
    }

    const cleanReason = (reason || '').trim();
    if ((action === 'suspend' || action === 'block') && cleanReason.length < 3) {
      return res.status(400).json({ error: `A clear reason is mandatory to ${action} an account.` });
    }

    const [existing] = await db.select().from(companies).where(eq(companies.id, companyId)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Company not found' });
    if (existing.status === 'deleted') {
      return res.status(409).json({ error: 'Deleted companies cannot change operational status.' });
    }

    const targetStatus =
      action === 'suspend' ? 'suspended' : action === 'block' ? 'blocked' : 'active';

    const outcome = await db.transaction(async (tx) => {
      const now = new Date();
      let entitlementWarning = '';
      let revokedKeysCount = 0;

      const [updatedCompany] = await tx
        .update(companies)
        .set({
          status: targetStatus,
          statusReason:
            targetStatus === 'active'
              ? ''
              : cleanReason,
          statusChangedByUid: req.dbUser!.uid,
          statusChangedAt: now,
          updatedAt: now,
        })
        .where(eq(companies.id, companyId))
        .returning();

      // Sync owner user status (never touch super_admin)
      const [ownerUser] = await tx
        .select()
        .from(users)
        .where(eq(users.uid, existing.ownerUid))
        .limit(1);
      if (ownerUser && ownerUser.role !== 'super_admin') {
        await tx
          .update(users)
          .set({ status: targetStatus, updatedAt: now })
          .where(eq(users.id, ownerUser.id));
      }

      if (action === 'block') {
        // Immediately revoke active API keys and invalidate offline tokens on block
        const revoked = await tx
          .update(apiKeys)
          .set({ status: 'revoked', revokedAt: now })
          .where(and(eq(apiKeys.companyId, companyId), eq(apiKeys.status, 'active')))
          .returning({ id: apiKeys.id });
        revokedKeysCount = revoked.length;

        await tx
          .update(licenses)
          .set({ status: 'suspended', offlineEntitlementToken: null, offlineExpiresAt: null })
          .where(eq(licenses.companyId, companyId));
      } else if (action === 'suspend') {
        await tx
          .update(licenses)
          .set({ status: 'suspended', offlineEntitlementToken: null, offlineExpiresAt: null })
          .where(and(eq(licenses.companyId, companyId), eq(licenses.status, 'active')));
      } else {
        // Activate / Unblock: verify subscription expiry & active binding first — never auto-activate expired plans
        const [latestSub] = await tx
          .select()
          .from(subscriptions)
          .where(eq(subscriptions.companyId, companyId))
          .orderBy(desc(subscriptions.createdAt))
          .limit(1);

        const [lic] = await tx
          .select()
          .from(licenses)
          .where(eq(licenses.companyId, companyId))
          .limit(1);

        const [boundApp] = await tx
          .select()
          .from(applications)
          .where(and(eq(applications.companyId, companyId), eq(applications.isActiveBinding, true)))
          .limit(1);

        const isSubExpired =
          !latestSub ||
          latestSub.status === 'expired' ||
          (latestSub.expiresAt !== null && new Date(latestSub.expiresAt) < now);

        if (isSubExpired) {
          if (latestSub && latestSub.status === 'active' && latestSub.expiresAt && new Date(latestSub.expiresAt) < now) {
            await tx
              .update(subscriptions)
              .set({ status: 'expired', updatedAt: now })
              .where(eq(subscriptions.id, latestSub.id));
          }
          if (lic && lic.status !== 'revoked') {
            await tx.update(licenses).set({ status: 'expired' }).where(eq(licenses.id, lic.id));
          }
          entitlementWarning =
            'Account reactivated, but subscription is expired. Assign or renew a subscription before SDK traffic can resume.';
        } else if (latestSub.status === 'pending') {
          entitlementWarning =
            'Account reactivated, but selected paid subscription is still pending payment approval.';
        } else if (!boundApp) {
          entitlementWarning =
            'Account reactivated, but no active bound application is currently linked.';
        } else if (lic && lic.status !== 'revoked') {
          await tx.update(licenses).set({ status: 'active' }).where(eq(licenses.id, lic.id));
        }

        const activeKeys = await tx
          .select({ id: apiKeys.id })
          .from(apiKeys)
          .where(and(eq(apiKeys.companyId, companyId), eq(apiKeys.status, 'active')));
        if (activeKeys.length === 0 && !entitlementWarning) {
          entitlementWarning =
            'Account and license reactivated. Because prior API keys were revoked, the client must generate a new API key in their portal.';
        }
      }

      await tx.insert(accountStatusHistory).values({
        companyId,
        previousStatus: existing.status,
        newStatus: targetStatus,
        reason: cleanReason || `Account ${action} by Owner`,
        actorUid: req.dbUser!.uid,
        actorEmail: req.dbUser!.email,
        actorRole: req.dbUser!.role,
      });

      return { updatedCompany, entitlementWarning, revokedKeysCount };
    });

    await createNotification({
      companyId,
      title:
        targetStatus === 'active'
          ? 'Account Reactivated'
          : targetStatus === 'suspended'
            ? 'Account Suspended'
            : 'Account Blocked',
      message:
        targetStatus === 'active'
          ? `Your account has been reactivated by INCORRUPT PRIVATE LIMITED. ${outcome.entitlementWarning}`
          : `Your workspace status changed to ${targetStatus.toUpperCase()}: ${cleanReason}`,
      type: targetStatus === 'active' ? 'success' : 'alert',
    });

    if (action === 'block' || action === 'suspend') {
      await recordSecurityEvent({
        companyId,
        actorUid: req.dbUser!.uid,
        actorEmail: req.dbUser!.email,
        eventType: `ACCOUNT_${targetStatus.toUpperCase()}`,
        severity: action === 'block' ? 'critical' : 'high',
        description: `Owner ${action}ed company '${existing.name}' (${existing.clientCode}): ${cleanReason}`,
        ipAddress: req.ip || '',
      });
    }

    await writeAuditLog({
      companyId,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: `ADMIN_ACCOUNT_${action.toUpperCase()}`,
      resourceType: 'company',
      resourceId: String(companyId),
      metadata: {
        previousStatus: existing.status,
        newStatus: targetStatus,
        reason: cleanReason,
        revokedKeysCount: outcome.revokedKeysCount,
      },
      ipAddress: req.ip || '',
    });

    res.json({
      company: outcome.updatedCompany,
      entitlementWarning: outcome.entitlementWarning,
      revokedKeysCount: outcome.revokedKeysCount,
    });
  } catch (err) {
    console.error('Admin account status update error:', err);
    res.status(500).json({ error: 'Failed to update account status' });
  }
});

// Safe Delete Preview & Execution (retains payments/subscriptions/audit logs, erases biometric templates & revokes keys/licenses)
adminRouter.get('/companies/:id/delete-preview', async (req, res) => {
  try {
    const companyId = Number(req.params.id);
    const [company] = await db.select().from(companies).where(eq(companies.id, companyId)).limit(1);
    if (!company) return res.status(404).json({ error: 'Company not found' });

    const [subRows, licRows, appRows, payCount, sessCount, tplCount, keyCount] = await Promise.all([
      db
        .select({ sub: subscriptions, planName: plans.name })
        .from(subscriptions)
        .innerJoin(plans, eq(subscriptions.planId, plans.id))
        .where(eq(subscriptions.companyId, companyId))
        .orderBy(desc(subscriptions.createdAt))
        .limit(1),
      db.select().from(licenses).where(eq(licenses.companyId, companyId)).limit(1),
      db.select().from(applications).where(eq(applications.companyId, companyId)),
      db.select({ c: count() }).from(payments).where(eq(payments.companyId, companyId)),
      db.select({ c: count() }).from(authSessions).where(eq(authSessions.companyId, companyId)),
      db.select({ c: count() }).from(faceTemplates).where(eq(faceTemplates.companyId, companyId)),
      db.select({ c: count() }).from(apiKeys).where(and(eq(apiKeys.companyId, companyId), eq(apiKeys.status, 'active'))),
    ]);

    const boundApp = appRows.find((a) => a.isActiveBinding) || appRows[0];
    res.json({
      preview: {
        companyId: company.id,
        companyName: company.name,
        clientName: company.clientName || company.name,
        clientCode: company.clientCode || `CLT-${1000 + company.id}`,
        companyCode: company.companyCode || `CMP-${1000 + company.id}`,
        activeSubscription: subRows[0] ? `${subRows[0].planName} (${subRows[0].sub.status})` : 'None',
        activeLicense: licRows[0] ? `${licRows[0].licenseKey} (${licRows[0].status})` : 'None',
        applicationName: boundApp?.name || company.registeredApplicationName || 'None',
        paymentRecordsCount: Number(payCount[0]?.c ?? 0),
        verificationRecordsCount: Number(sessCount[0]?.c ?? 0),
        faceTemplatesCount: Number(tplCount[0]?.c ?? 0),
        activeApiKeysCount: Number(keyCount[0]?.c ?? 0),
        applicationsCount: appRows.length,
      },
    });
  } catch (err) {
    console.error('Delete preview error:', err);
    res.status(500).json({ error: 'Failed to load deletion preview' });
  }
});

adminRouter.post('/companies/:id/delete', async (req: AuthRequest, res) => {
  try {
    const companyId = Number(req.params.id);
    const { reason, confirmText } = req.body as { reason?: string; confirmText?: string };
    if (!reason || reason.trim().length < 3) {
      return res.status(400).json({ error: 'Deletion reason is mandatory.' });
    }
    const [existing] = await db.select().from(companies).where(eq(companies.id, companyId)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Company not found' });
    if (existing.status === 'deleted') {
      return res.status(409).json({ error: 'Company has already been deleted.' });
    }

    const expectedConfirm = existing.name.trim().toLowerCase();
    const providedConfirm = (confirmText || '').trim().toLowerCase();
    if (providedConfirm !== 'delete' && providedConfirm !== expectedConfirm) {
      return res.status(400).json({
        error: `Confirmation mismatch. Type DELETE or '${existing.name}' to confirm permanent deactivation.`,
      });
    }

    const result = await db.transaction(async (tx) => {
      const now = new Date();

      const deletedTemplates = await tx
        .delete(faceTemplates)
        .where(eq(faceTemplates.companyId, companyId))
        .returning({ id: faceTemplates.id });

      const revokedKeys = await tx
        .update(apiKeys)
        .set({ status: 'revoked', revokedAt: now })
        .where(eq(apiKeys.companyId, companyId))
        .returning({ id: apiKeys.id });

      await tx
        .update(licenses)
        .set({
          status: 'revoked',
          revokedReason: `Company deleted by Owner: ${reason.trim()}`,
          offlineEntitlementToken: null,
          offlineExpiresAt: null,
        })
        .where(eq(licenses.companyId, companyId));

      await tx
        .update(applications)
        .set({ isActiveBinding: false, status: 'disabled', unboundAt: now, updatedAt: now })
        .where(eq(applications.companyId, companyId));

      await tx
        .update(subscriptions)
        .set({ status: 'cancelled', updatedAt: now })
        .where(and(eq(subscriptions.companyId, companyId), inArray(subscriptions.status, ['active', 'pending'])));

      const [updatedCompany] = await tx
        .update(companies)
        .set({
          status: 'deleted',
          statusReason: reason.trim(),
          deletedAt: now,
          deletedByUid: req.dbUser!.uid,
          deletionReason: reason.trim(),
          updatedAt: now,
        })
        .where(eq(companies.id, companyId))
        .returning();

      // Mark owner user as deleted if they do not own any other non-deleted company and are not super_admin
      const [ownerUser] = await tx.select().from(users).where(eq(users.uid, existing.ownerUid)).limit(1);
      if (ownerUser && ownerUser.role !== 'super_admin') {
        const otherMemberships = await tx
          .select({ company: companies })
          .from(companyMembers)
          .innerJoin(companies, eq(companyMembers.companyId, companies.id))
          .where(eq(companyMembers.userId, ownerUser.id));
        const hasOtherActiveCompany = otherMemberships.some(
          (m) => m.company.id !== companyId && m.company.status !== 'deleted'
        );
        if (!hasOtherActiveCompany) {
          await tx
            .update(users)
            .set({ status: 'deleted', updatedAt: now })
            .where(eq(users.id, ownerUser.id));
        }
      }

      const [payCnt] = await tx.select({ c: count() }).from(payments).where(eq(payments.companyId, companyId));
      const [sessCnt] = await tx.select({ c: count() }).from(authSessions).where(eq(authSessions.companyId, companyId));

      await tx.insert(accountStatusHistory).values({
        companyId,
        previousStatus: existing.status,
        newStatus: 'deleted',
        reason: reason.trim(),
        actorUid: req.dbUser!.uid,
        actorEmail: req.dbUser!.email,
        actorRole: req.dbUser!.role,
      });

      await tx.insert(companyDeletionHistory).values({
        companyId,
        companyName: existing.name,
        clientName: existing.clientName,
        clientCode: existing.clientCode,
        companyCode: existing.companyCode,
        actorUid: req.dbUser!.uid,
        actorEmail: req.dbUser!.email,
        reason: reason.trim(),
        snapshotSummary: {
          erasedTemplates: deletedTemplates.length,
          revokedApiKeys: revokedKeys.length,
          preservedPayments: Number(payCnt?.c ?? 0),
          preservedVerificationSessions: Number(sessCnt?.c ?? 0),
        },
      });

      return {
        company: updatedCompany,
        erasedTemplates: deletedTemplates.length,
        revokedApiKeys: revokedKeys.length,
      };
    });

    await writeAuditLog({
      companyId,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'ADMIN_COMPANY_SAFE_DELETED',
      resourceType: 'company',
      resourceId: String(companyId),
      metadata: {
        reason: reason.trim(),
        erasedTemplates: result.erasedTemplates,
        revokedApiKeys: result.revokedApiKeys,
      },
      ipAddress: req.ip || '',
    });

    res.json({ deleted: true, ...result });
  } catch (err) {
    console.error('Safe delete company error:', err);
    res.status(500).json({ error: 'Failed to safely delete client/company' });
  }
});

// Manual Subscription Assignment / Upgrade / Downgrade / Change / Extend with Automatic Entitlements
adminRouter.post('/companies/:id/subscription', async (req: AuthRequest, res) => {
  try {
    const companyId = Number(req.params.id);
    const {
      planId,
      actionType,
      applyTiming,
      startsAt,
      expiresAt,
      extendDays,
      customPriceCents,
      apiLimitMonthly,
      authLimitMonthly,
      enrollmentLimitMonthly,
      deviceLimit,
      appLimit,
      allowedPlatforms,
      gpsAccess,
      livenessAccess,
      duplicateDetectionEnabled,
      voiceInstructionsEnabled,
      maxTransferCount,
      customPermissions,
      adminNotes,
      reason,
    } = req.body as {
      planId?: number;
      actionType?: 'upgrade' | 'downgrade' | 'change' | 'extend' | 'custom_assign';
      applyTiming?: 'immediate' | 'next_renewal';
      startsAt?: string;
      expiresAt?: string | null;
      extendDays?: number;
      customPriceCents?: number | null;
      apiLimitMonthly?: number;
      authLimitMonthly?: number;
      enrollmentLimitMonthly?: number;
      deviceLimit?: number;
      appLimit?: number;
      allowedPlatforms?: string[];
      gpsAccess?: boolean;
      livenessAccess?: boolean;
      duplicateDetectionEnabled?: boolean;
      voiceInstructionsEnabled?: boolean;
      maxTransferCount?: number;
      customPermissions?: Record<string, unknown>;
      adminNotes?: string;
      reason?: string;
    };

    const [company] = await db.select().from(companies).where(eq(companies.id, companyId)).limit(1);
    if (!company) return res.status(404).json({ error: 'Company not found' });
    if (company.status === 'deleted') {
      return res.status(409).json({ error: 'Cannot modify subscription for a deleted company.' });
    }

    const timing = applyTiming === 'next_renewal' ? 'next_renewal' : 'immediate';

    const outcome = await db.transaction(async (tx) => {
      const now = new Date();
      const [currentSub] = await tx
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.companyId, companyId))
        .orderBy(desc(subscriptions.createdAt))
        .limit(1);

      const resolvedPlanId = Number(planId || currentSub?.planId);
      if (!resolvedPlanId) throw new Error('PLAN_REQUIRED');
      const [targetPlan] = await tx.select().from(plans).where(eq(plans.id, resolvedPlanId)).limit(1);
      if (!targetPlan) throw new Error('PLAN_NOT_FOUND');

      const [prevPlan] = currentSub
        ? await tx.select().from(plans).where(eq(plans.id, currentSub.planId)).limit(1)
        : [undefined];

      const [lic] = await tx.select().from(licenses).where(eq(licenses.companyId, companyId)).limit(1);

      const resolvedAction =
        actionType ||
        (prevPlan && targetPlan.priceCents > prevPlan.priceCents
          ? 'upgrade'
          : prevPlan && targetPlan.priceCents < prevPlan.priceCents
            ? 'downgrade'
            : 'change');

      // Compute final entitlement settings merging explicit overrides with targetPlan defaults
      const nextApiLimit =
        typeof apiLimitMonthly === 'number' && apiLimitMonthly >= 1
          ? Math.floor(apiLimitMonthly)
          : targetPlan.apiLimitMonthly;
      const nextAuthLimit =
        typeof authLimitMonthly === 'number' && authLimitMonthly >= 1
          ? Math.floor(authLimitMonthly)
          : targetPlan.authLimitMonthly;
      const nextEnrollLimit =
        typeof enrollmentLimitMonthly === 'number' && enrollmentLimitMonthly >= 1
          ? Math.floor(enrollmentLimitMonthly)
          : targetPlan.enrollmentLimitMonthly;
      const nextDeviceLimit =
        typeof deviceLimit === 'number' && deviceLimit >= 1 ? Math.floor(deviceLimit) : targetPlan.deviceLimit;
      const nextAppLimit =
        typeof appLimit === 'number' && appLimit >= 1 ? Math.floor(appLimit) : targetPlan.appLimit;
      const nextPlatforms =
        Array.isArray(allowedPlatforms) && allowedPlatforms.length > 0
          ? allowedPlatforms.map(String)
          : targetPlan.allowedPlatforms;
      const nextGps = gpsAccess !== undefined ? Boolean(gpsAccess) : targetPlan.gpsEnabled;
      const nextLiveness =
        livenessAccess !== undefined ? Boolean(livenessAccess) : targetPlan.livenessEnabled;
      const nextDup =
        duplicateDetectionEnabled !== undefined
          ? Boolean(duplicateDetectionEnabled)
          : targetPlan.duplicateDetectionEnabled;
      const nextVoice =
        voiceInstructionsEnabled !== undefined
          ? Boolean(voiceInstructionsEnabled)
          : targetPlan.voiceInstructionsEnabled;
      const nextTransfers =
        typeof maxTransferCount === 'number' && maxTransferCount >= 0
          ? Math.floor(maxTransferCount)
          : targetPlan.transferLimit;
      const nextCustomPerms =
        customPermissions && typeof customPermissions === 'object'
          ? customPermissions
          : targetPlan.otherPermissions || {};

      // Resolve start & expiry timestamps
      const nextStart = startsAt ? new Date(startsAt) : currentSub?.startsAt || now;
      let nextExpires: Date | null = null;
      if (expiresAt === null) {
        nextExpires = null;
      } else if (typeof expiresAt === 'string' && expiresAt.trim()) {
        nextExpires = new Date(expiresAt);
      } else if (typeof extendDays === 'number' && extendDays > 0) {
        const base =
          currentSub?.expiresAt && new Date(currentSub.expiresAt) > now
            ? new Date(currentSub.expiresAt)
            : now;
        const d = new Date(base);
        d.setDate(d.getDate() + Math.floor(extendDays));
        nextExpires = d;
      } else if (resolvedAction === 'extend' && currentSub?.expiresAt) {
        const d = new Date(currentSub.expiresAt);
        d.setMonth(d.getMonth() + 1);
        nextExpires = d;
      } else {
        const d = new Date(nextStart);
        switch (targetPlan.billingCycle) {
          case 'monthly':
            d.setMonth(d.getMonth() + 1);
            nextExpires = d;
            break;
          case 'quarterly':
            d.setMonth(d.getMonth() + 3);
            nextExpires = d;
            break;
          case 'half_yearly':
            d.setMonth(d.getMonth() + 6);
            nextExpires = d;
            break;
          case 'yearly':
            d.setFullYear(d.getFullYear() + 1);
            nextExpires = d;
            break;
          default:
            nextExpires = null;
        }
      }

      const previousSnapshot = {
        planId: prevPlan?.id ?? null,
        planName: prevPlan?.name ?? 'None',
        status: currentSub?.status ?? 'none',
        expiresAt: currentSub?.expiresAt ?? null,
        apiLimitMonthly: lic?.apiLimitMonthly ?? 0,
        authLimitMonthly: lic?.authLimitMonthly ?? 0,
        enrollmentLimitMonthly: lic?.enrollmentLimitMonthly ?? 0,
        deviceLimit: lic?.deviceLimit ?? 0,
        appLimit: lic?.appLimit ?? 1,
      };

      const newSnapshot = {
        planId: targetPlan.id,
        planName: targetPlan.name,
        customPriceCents: customPriceCents ?? null,
        expiresAt: nextExpires,
        apiLimitMonthly: nextApiLimit,
        authLimitMonthly: nextAuthLimit,
        enrollmentLimitMonthly: nextEnrollLimit,
        deviceLimit: nextDeviceLimit,
        appLimit: nextAppLimit,
        allowedPlatforms: nextPlatforms,
        gpsAccess: nextGps,
        livenessAccess: nextLiveness,
        duplicateDetectionEnabled: nextDup,
        voiceInstructionsEnabled: nextVoice,
        maxTransferCount: nextTransfers,
      };

      if (timing === 'next_renewal' && currentSub && currentSub.status === 'active') {
        const effectiveAt =
          currentSub.expiresAt && new Date(currentSub.expiresAt) > now
            ? new Date(currentSub.expiresAt)
            : nextExpires || now;

        const [scheduledSub] = await tx
          .update(subscriptions)
          .set({
            pendingPlanId: targetPlan.id,
            pendingChangeEffectiveAt: effectiveAt,
            pendingCustomSettings: {
              ...newSnapshot,
              customPermissions: nextCustomPerms,
            },
            adminNotes: (adminNotes || currentSub.adminNotes || '').trim(),
            updatedAt: now,
          })
          .where(eq(subscriptions.id, currentSub.id))
          .returning();

        await tx.insert(subscriptionChangeHistory).values({
          companyId,
          subscriptionId: scheduledSub.id,
          previousPlanId: prevPlan?.id ?? null,
          previousPlanName: prevPlan?.name ?? 'None',
          newPlanId: targetPlan.id,
          newPlanName: targetPlan.name,
          actionType: resolvedAction,
          applyTiming: 'next_renewal',
          customPriceCents: customPriceCents ?? null,
          previousSnapshot,
          newSnapshot,
          reason: (reason || `Scheduled ${resolvedAction} for next renewal`).trim(),
          adminUid: req.dbUser!.uid,
          adminEmail: req.dbUser!.email,
        });

        return { subscription: scheduledSub, license: lic, plan: targetPlan, scheduled: true };
      }

      // Immediate application: supersede old active/pending subs, activate new sub + license entitlements
      await tx
        .update(subscriptions)
        .set({ status: 'expired', updatedAt: now })
        .where(and(eq(subscriptions.companyId, companyId), eq(subscriptions.status, 'active')));
      await tx
        .update(subscriptions)
        .set({ status: 'cancelled', updatedAt: now })
        .where(and(eq(subscriptions.companyId, companyId), eq(subscriptions.status, 'pending')));

      const [newSub] = await tx
        .insert(subscriptions)
        .values({
          companyId,
          planId: targetPlan.id,
          status: 'active',
          customPriceCents: customPriceCents ?? null,
          adminNotes: (adminNotes || `Manually assigned by Owner (${resolvedAction})`).trim(),
          assignedByUid: req.dbUser!.uid,
          startsAt: nextStart,
          expiresAt: nextExpires,
        })
        .returning();

      const nextTier =
        targetPlan.billingCycle === 'free'
          ? 'free'
          : targetPlan.billingCycle === 'enterprise'
            ? 'enterprise'
            : 'paid';

      let updatedLic = lic;
      if (lic) {
        const [savedLic] = await tx
          .update(licenses)
          .set({
            subscriptionId: newSub.id,
            tier: nextTier,
            status: company.status === 'active' ? 'active' : 'suspended',
            allowedPlatforms: nextPlatforms,
            deviceLimit: nextDeviceLimit,
            apiLimitMonthly: nextApiLimit,
            authLimitMonthly: nextAuthLimit,
            enrollmentLimitMonthly: nextEnrollLimit,
            appLimit: nextAppLimit,
            gpsAccess: nextGps,
            livenessAccess: nextLiveness,
            duplicateDetectionEnabled: nextDup,
            voiceInstructionsEnabled: nextVoice,
            customPermissions: nextCustomPerms,
            maxTransferCount: nextTransfers,
            offlineEntitlementToken: null,
            offlineExpiresAt: null,
            startsAt: nextStart,
            expiresAt: nextExpires,
          })
          .where(eq(licenses.id, lic.id))
          .returning();
        updatedLic = savedLic;
      }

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
        subscriptionId: newSub.id,
        previousPlanId: prevPlan?.id ?? null,
        previousPlanName: prevPlan?.name ?? 'None',
        newPlanId: targetPlan.id,
        newPlanName: targetPlan.name,
        actionType: resolvedAction,
        applyTiming: 'immediate',
        customPriceCents: customPriceCents ?? null,
        previousSnapshot,
        newSnapshot: { ...newSnapshot, revokedProductionKeys: revokedProdKeys },
        reason: (reason || `Immediate ${resolvedAction} by Owner`).trim(),
        adminUid: req.dbUser!.uid,
        adminEmail: req.dbUser!.email,
      });

      return { subscription: newSub, license: updatedLic, plan: targetPlan, scheduled: false, revokedProdKeys };
    });

    await createNotification({
      companyId,
      title: outcome.scheduled ? 'Subscription Change Scheduled' : 'Subscription Plan Updated',
      message: outcome.scheduled
        ? `Your subscription will transition to ${outcome.plan.name} at next renewal.`
        : `Your subscription is now ${outcome.plan.name} (${outcome.license?.apiLimitMonthly.toLocaleString() ?? 0} API req/mo, ${outcome.license?.deviceLimit ?? 0} devices).${outcome.revokedProdKeys ? ` ${outcome.revokedProdKeys} production API key(s) were revoked upon downgrade to Free.` : ''}`,
      type: outcome.revokedProdKeys ? 'warning' : 'success',
    });

    await writeAuditLog({
      companyId,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: outcome.scheduled ? 'ADMIN_SUBSCRIPTION_SCHEDULED' : 'ADMIN_SUBSCRIPTION_UPDATED',
      resourceType: 'subscription',
      resourceId: String(outcome.subscription.id),
      metadata: {
        planId: outcome.plan.id,
        planName: outcome.plan.name,
        timing,
        revokedProductionKeys: outcome.revokedProdKeys ?? 0,
        reason: reason || '',
      },
      ipAddress: req.ip || '',
    });

    res.json(outcome);
  } catch (err: unknown) {
    const code = err instanceof Error ? err.message : '';
    if (code === 'PLAN_REQUIRED') return res.status(400).json({ error: 'planId is required.' });
    if (code === 'PLAN_NOT_FOUND') return res.status(404).json({ error: 'Target plan not found.' });
    console.error('Admin subscription update error:', err);
    res.status(500).json({ error: 'Failed to update client subscription' });
  }
});

// Custom Quota Overrides for a Client Company's active license
adminRouter.patch('/companies/:id/quotas', async (req: AuthRequest, res) => {
  try {
    const companyId = Number(req.params.id);
    const {
      apiLimitMonthly,
      authLimitMonthly,
      enrollmentLimitMonthly,
      deviceLimit,
      appLimit,
      maxTransferCount,
      gpsAccess,
      livenessAccess,
      duplicateDetectionEnabled,
      voiceInstructionsEnabled,
    } = req.body as {
      apiLimitMonthly?: number;
      authLimitMonthly?: number;
      enrollmentLimitMonthly?: number;
      deviceLimit?: number;
      appLimit?: number;
      maxTransferCount?: number;
      gpsAccess?: boolean;
      livenessAccess?: boolean;
      duplicateDetectionEnabled?: boolean;
      voiceInstructionsEnabled?: boolean;
    };

    const [lic] = await db.select().from(licenses).where(eq(licenses.companyId, companyId)).limit(1);
    if (!lic) return res.status(404).json({ error: 'No license found for this company.' });

    const now = new Date();
    const [updated] = await db
      .update(licenses)
      .set({
        apiLimitMonthly:
          typeof apiLimitMonthly === 'number' && apiLimitMonthly >= 100
            ? Math.floor(apiLimitMonthly)
            : lic.apiLimitMonthly,
        authLimitMonthly:
          typeof authLimitMonthly === 'number' && authLimitMonthly >= 50
            ? Math.floor(authLimitMonthly)
            : lic.authLimitMonthly,
        enrollmentLimitMonthly:
          typeof enrollmentLimitMonthly === 'number' && enrollmentLimitMonthly >= 10
            ? Math.floor(enrollmentLimitMonthly)
            : lic.enrollmentLimitMonthly,
        deviceLimit:
          typeof deviceLimit === 'number' && deviceLimit >= 1 ? Math.floor(deviceLimit) : lic.deviceLimit,
        appLimit: typeof appLimit === 'number' && appLimit >= 1 ? Math.floor(appLimit) : lic.appLimit,
        maxTransferCount:
          typeof maxTransferCount === 'number' && maxTransferCount >= 0
            ? Math.floor(maxTransferCount)
            : lic.maxTransferCount,
        gpsAccess: gpsAccess !== undefined ? Boolean(gpsAccess) : lic.gpsAccess,
        livenessAccess: livenessAccess !== undefined ? Boolean(livenessAccess) : lic.livenessAccess,
        duplicateDetectionEnabled:
          duplicateDetectionEnabled !== undefined
            ? Boolean(duplicateDetectionEnabled)
            : lic.duplicateDetectionEnabled,
        voiceInstructionsEnabled:
          voiceInstructionsEnabled !== undefined
            ? Boolean(voiceInstructionsEnabled)
            : lic.voiceInstructionsEnabled,
        offlineEntitlementToken: null,
        offlineExpiresAt: null,
      })
      .where(eq(licenses.id, lic.id))
      .returning();

    await db
      .update(subscriptions)
      .set({ updatedAt: now })
      .where(and(eq(subscriptions.companyId, companyId), eq(subscriptions.status, 'active')));

    await writeAuditLog({
      companyId,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'ADMIN_CUSTOM_QUOTA_UPDATED',
      resourceType: 'license',
      resourceId: String(lic.id),
      metadata: {
        apiLimitMonthly: updated.apiLimitMonthly,
        authLimitMonthly: updated.authLimitMonthly,
        enrollmentLimitMonthly: updated.enrollmentLimitMonthly,
        deviceLimit: updated.deviceLimit,
        maxTransferCount: updated.maxTransferCount,
      },
      ipAddress: req.ip || '',
    });

    res.json({ license: updated });
  } catch (err) {
    console.error('Update custom quotas error:', err);
    res.status(500).json({ error: 'Failed to update client quotas' });
  }
});

// Legacy DELETE verb routed through safe check so financial/audit records are never accidentally wiped without reason
adminRouter.delete('/companies/:id', async (_req, res) => {
  return res.status(400).json({
    error: 'Use POST /api/admin/companies/:id/delete with confirmation text and deletion reason so financial and compliance history is preserved.',
  });
});

// Applications Oversight
adminRouter.get('/applications', async (_req, res) => {
  try {
    const [apps, compList, platformList] = await Promise.all([
      db.select().from(applications).orderBy(desc(applications.isActiveBinding), desc(applications.createdAt)),
      db.select().from(companies),
      db.select().from(applicationPlatforms),
    ]);
    const compMap = new Map(compList.map((c) => [c.id, c.name]));
    res.json({
      applications: apps.map((a) => ({
        ...a,
        companyName: compMap.get(a.companyId) || `Company #${a.companyId}`,
        registeredPlatforms: platformList.filter((p) => p.appId === a.id),
      })),
    });
  } catch (err) {
    console.error('Admin applications error:', err);
    res.status(500).json({ error: 'Failed to load applications' });
  }
});

// Owner Transfer Management (Search, Date filter, Approve/Reject pending transfers, Export CSV/JSON)
adminRouter.get('/transfers', async (req, res) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const status = typeof req.query.status === 'string' ? req.query.status : 'all';
    const from = typeof req.query.from === 'string' && req.query.from ? new Date(req.query.from) : null;
    const to = typeof req.query.to === 'string' && req.query.to ? new Date(req.query.to) : null;

    const [logs, compList, licList] = await Promise.all([
      db.select().from(applicationTransferLogs).orderBy(desc(applicationTransferLogs.createdAt)).limit(300),
      db.select().from(companies),
      db.select().from(licenses),
    ]);

    const compMap = new Map(compList.map((c) => [c.id, c]));
    const licMap = new Map(licList.map((l) => [l.id, l]));

    let rows = logs.map((l) => ({
      ...l,
      companyName: compMap.get(l.companyId)?.name || `Company #${l.companyId}`,
      companyStatus: compMap.get(l.companyId)?.status || 'active',
      licenseKey: licMap.get(l.licenseId)?.licenseKey || '',
      transferCount: licMap.get(l.licenseId)?.transferCount ?? 0,
      maxTransferCount: licMap.get(l.licenseId)?.maxTransferCount ?? 5,
    }));

    if (status !== 'all') rows = rows.filter((r) => r.status === status);
    if (from && !Number.isNaN(from.getTime())) rows = rows.filter((r) => new Date(r.createdAt) >= from);
    if (to && !Number.isNaN(to.getTime())) rows = rows.filter((r) => new Date(r.createdAt) <= to);
    if (search) {
      rows = rows.filter(
        (r) =>
          r.companyName.toLowerCase().includes(search) ||
          r.oldAppName.toLowerCase().includes(search) ||
          r.newAppName.toLowerCase().includes(search) ||
          r.oldIdentifier.toLowerCase().includes(search) ||
          r.newIdentifier.toLowerCase().includes(search) ||
          r.initiatedByEmail.toLowerCase().includes(search) ||
          r.licenseKey.toLowerCase().includes(search)
      );
    }

    res.json({ transfers: rows });
  } catch (err) {
    console.error('Admin transfers error:', err);
    res.status(500).json({ error: 'Failed to load transfer logs' });
  }
});

adminRouter.post('/transfers/:id/approve', async (req: AuthRequest, res) => {
  try {
    const transferId = Number(req.params.id);
    const result = await db.transaction(async (tx) => {
      const [log] = await tx
        .select()
        .from(applicationTransferLogs)
        .where(eq(applicationTransferLogs.id, transferId))
        .limit(1);
      if (!log) throw new Error('NOT_FOUND');
      if (log.status !== 'pending_approval') throw new Error('NOT_PENDING');

      const [lic] = await tx.select().from(licenses).where(eq(licenses.id, log.licenseId)).limit(1);
      if (!lic || lic.status !== 'active') throw new Error('LICENSE_NOT_ACTIVE');

      const now = new Date();
      await tx
        .update(applications)
        .set({ isActiveBinding: false, status: 'transferred', unboundAt: now, updatedAt: now })
        .where(and(eq(applications.companyId, log.companyId), eq(applications.isActiveBinding, true)));

      await tx
        .update(applications)
        .set({ isActiveBinding: true, status: 'active', boundAt: now, updatedAt: now })
        .where(eq(applications.id, log.newAppId));

      await tx
        .update(licenses)
        .set({
          appId: log.newAppId,
          transferCount: lic.transferCount + 1,
          lastTransferredAt: now,
          offlineEntitlementToken: null,
          offlineExpiresAt: null,
        })
        .where(eq(licenses.id, lic.id));

      await tx
        .update(apiKeys)
        .set({ appId: log.newAppId })
        .where(and(eq(apiKeys.companyId, log.companyId), eq(apiKeys.status, 'active')));

      const [updatedLog] = await tx
        .update(applicationTransferLogs)
        .set({ status: 'completed', approvedByUid: req.dbUser!.uid, completedAt: now })
        .where(eq(applicationTransferLogs.id, transferId))
        .returning();

      return updatedLog;
    });

    await createNotification({
      companyId: result.companyId,
      title: 'SDK Transfer Approved',
      message: `Your SDK license transfer from '${result.oldAppName}' to '${result.newAppName}' has been approved and activated.`,
      type: 'success',
    });

    await writeAuditLog({
      companyId: result.companyId,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'ADMIN_TRANSFER_APPROVED',
      resourceType: 'application_transfer',
      resourceId: String(transferId),
      ipAddress: req.ip || '',
    });

    res.json({ transfer: result });
  } catch (err: unknown) {
    const code = err instanceof Error ? err.message : '';
    if (code === 'NOT_FOUND') return res.status(404).json({ error: 'Transfer record not found' });
    if (code === 'NOT_PENDING') return res.status(409).json({ error: 'Transfer is not pending approval' });
    if (code === 'LICENSE_NOT_ACTIVE') return res.status(403).json({ error: 'License is no longer active' });
    console.error('Approve transfer error:', err);
    res.status(500).json({ error: 'Failed to approve transfer' });
  }
});

adminRouter.post('/transfers/:id/reject', async (req: AuthRequest, res) => {
  try {
    const transferId = Number(req.params.id);
    const { rejectionReason } = req.body as { rejectionReason?: string };
    if (!rejectionReason || rejectionReason.trim().length < 3) {
      return res.status(400).json({ error: 'Rejection reason is required.' });
    }

    const [log] = await db
      .select()
      .from(applicationTransferLogs)
      .where(eq(applicationTransferLogs.id, transferId))
      .limit(1);
    if (!log) return res.status(404).json({ error: 'Transfer record not found' });
    if (log.status !== 'pending_approval') {
      return res.status(409).json({ error: 'Only pending transfers can be rejected.' });
    }

    const [updated] = await db
      .update(applicationTransferLogs)
      .set({
        status: 'rejected',
        approvedByUid: req.dbUser!.uid,
        rejectionReason: rejectionReason.trim(),
      })
      .where(eq(applicationTransferLogs.id, transferId))
      .returning();

    await createNotification({
      companyId: log.companyId,
      title: 'SDK Transfer Rejected',
      message: `Transfer request to '${log.newAppName}' was rejected: ${rejectionReason.trim()}`,
      type: 'alert',
    });

    res.json({ transfer: updated });
  } catch (err) {
    console.error('Reject transfer error:', err);
    res.status(500).json({ error: 'Failed to reject transfer' });
  }
});

adminRouter.get('/transfers/export', async (req, res) => {
  try {
    const format = req.query.format === 'json' ? 'json' : 'csv';
    const [logs, compList] = await Promise.all([
      db.select().from(applicationTransferLogs).orderBy(desc(applicationTransferLogs.createdAt)),
      db.select().from(companies),
    ]);
    const compMap = new Map(compList.map((c) => [c.id, c.name]));

    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', 'attachment; filename="incorrupt-sdk-transfers.json"');
      return res.send(JSON.stringify(logs, null, 2));
    }

    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = [
      'id',
      'companyName',
      'oldAppName',
      'oldPlatform',
      'oldIdentifier',
      'newAppName',
      'newPlatform',
      'newIdentifier',
      'initiatedByEmail',
      'reason',
      'status',
      'suspiciousFlag',
      'createdAt',
      'completedAt',
    ].join(',');
    const lines = logs.map((l) =>
      [
        l.id,
        esc(compMap.get(l.companyId) || l.companyId),
        esc(l.oldAppName),
        esc(l.oldPlatform),
        esc(l.oldIdentifier),
        esc(l.newAppName),
        esc(l.newPlatform),
        esc(l.newIdentifier),
        esc(l.initiatedByEmail),
        esc(l.reason),
        esc(l.status),
        l.suspiciousFlag,
        esc(l.createdAt),
        esc(l.completedAt || ''),
      ].join(',')
    );

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="incorrupt-sdk-transfers.csv"');
    res.send([header, ...lines].join('\n'));
  } catch (err) {
    console.error('Export transfers error:', err);
    res.status(500).json({ error: 'Failed to export transfer logs' });
  }
});

// Plan management with full lifecycle, affected-client preview, duplication, archive, and safe delete
adminRouter.get('/plans', async (_req, res) => {
  try {
    const [planRows, subRows, historyRows] = await Promise.all([
      db.select().from(plans).orderBy(plans.priceCents),
      db.select().from(subscriptions),
      db.select().from(planChangeHistory).orderBy(desc(planChangeHistory.createdAt)).limit(100),
    ]);

    res.json({
      plans: planRows.map((p) => {
        const planSubs = subRows.filter((s) => s.planId === p.id);
        const activeSubs = planSubs.filter((s) => s.status === 'active');
        return {
          ...p,
          activeSubscribersCount: activeSubs.length,
          totalSubscribersCount: planSubs.length,
        };
      }),
      planHistory: historyRows,
    });
  } catch (err) {
    console.error('Admin get plans error:', err);
    res.status(500).json({ error: 'Failed to load plans' });
  }
});

adminRouter.get('/plans/:id/affected', async (req, res) => {
  try {
    const planId = Number(req.params.id);
    const [activeSubs, allSubs, payCount] = await Promise.all([
      db
        .select({
          subscriptionId: subscriptions.id,
          companyId: companies.id,
          companyName: companies.name,
          clientCode: companies.clientCode,
          expiresAt: subscriptions.expiresAt,
        })
        .from(subscriptions)
        .innerJoin(companies, eq(subscriptions.companyId, companies.id))
        .where(and(eq(subscriptions.planId, planId), eq(subscriptions.status, 'active'))),
      db.select({ c: count() }).from(subscriptions).where(eq(subscriptions.planId, planId)),
      db.select({ c: count() }).from(payments).where(eq(payments.planId, planId)),
    ]);

    res.json({
      activeSubscribersCount: activeSubs.length,
      historicalSubscribersCount: Number(allSubs[0]?.c ?? 0),
      paymentRecordsCount: Number(payCount[0]?.c ?? 0),
      affectedCompanies: activeSubs,
    });
  } catch (err) {
    console.error('Plan affected preview error:', err);
    res.status(500).json({ error: 'Failed to load affected subscribers' });
  }
});

adminRouter.post('/plans', async (req: AuthRequest, res) => {
  try {
    const b = req.body as Record<string, unknown>;
    if (typeof b.name !== 'string' || !b.name.trim() || typeof b.billingCycle !== 'string') {
      return res.status(400).json({ error: 'Plan name and billingCycle are required.' });
    }
    const slug = `${b.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
    const status =
      b.status === 'inactive' || b.status === 'archived'
        ? b.status
        : b.isActive === false
          ? 'inactive'
          : 'active';
    const planCode =
      typeof b.planCode === 'string' && b.planCode.trim()
        ? b.planCode.trim().toUpperCase()
        : `PLN-${b.name.toUpperCase().replace(/[^A-Z0-9]+/g, '-').slice(0, 12)}-${Date.now().toString(36).toUpperCase().slice(-4)}`;

    const [created] = await db
      .insert(plans)
      .values({
        name: b.name.trim(),
        planCode,
        planCategory: typeof b.planCategory === 'string' && b.planCategory.trim() ? b.planCategory.trim() : 'commercial',
        slug,
        description: typeof b.description === 'string' ? b.description.trim() : '',
        billingCycle: b.billingCycle,
        priceCents: Number(b.priceCents || 0),
        currency: typeof b.currency === 'string' ? b.currency : 'USD',
        apiLimitMonthly: Number(b.apiLimitMonthly || 10000),
        authLimitMonthly: Number(b.authLimitMonthly || 2500),
        deviceLimit: Number(b.deviceLimit || 50),
        appLimit: Number(b.appLimit || 1),
        allowedPlatforms: Array.isArray(b.allowedPlatforms)
          ? b.allowedPlatforms.map(String)
          : ['web', 'android', 'ios', 'flutter', 'react-native'],
        gpsEnabled: b.gpsEnabled !== undefined ? Boolean(b.gpsEnabled) : true,
        livenessEnabled: b.livenessEnabled !== undefined ? Boolean(b.livenessEnabled) : true,
        duplicateDetectionEnabled:
          b.duplicateDetectionEnabled !== undefined ? Boolean(b.duplicateDetectionEnabled) : true,
        voiceInstructionsEnabled:
          b.voiceInstructionsEnabled !== undefined ? Boolean(b.voiceInstructionsEnabled) : true,
        enrollmentLimitMonthly: Number(b.enrollmentLimitMonthly || 1000),
        transferLimit: Number(b.transferLimit || 5),
        supportLevel: typeof b.supportLevel === 'string' ? b.supportLevel : 'standard',
        otherPermissions:
          b.otherPermissions && typeof b.otherPermissions === 'object'
            ? (b.otherPermissions as Record<string, unknown>)
            : {},
        status,
        isActive: status === 'active',
        archivedAt: status === 'archived' ? new Date() : null,
      })
      .returning();

    await db.insert(planChangeHistory).values({
      planId: created.id,
      planName: created.name,
      actionType: 'created',
      applyScope: 'new_only',
      affectedCompanyIds: [],
      changes: { planCode: created.planCode, priceCents: created.priceCents, billingCycle: created.billingCycle },
      reason: 'Created by Owner',
      adminUid: req.dbUser!.uid,
      adminEmail: req.dbUser!.email,
    });

    await writeAuditLog({
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'PLAN_CREATED',
      resourceType: 'plan',
      resourceId: String(created.id),
      ipAddress: req.ip || '',
    });

    res.status(201).json({ plan: created });
  } catch (err) {
    console.error('Create plan error:', err);
    res.status(500).json({ error: 'Failed to create plan' });
  }
});

adminRouter.patch('/plans/:id', async (req: AuthRequest, res) => {
  try {
    const planId = Number(req.params.id);
    const b = req.body as Record<string, unknown>;
    const applyScope =
      b.applyScope === 'immediate' || b.applyScope === 'next_renewal' ? b.applyScope : 'new_only';

    const [existing] = await db.select().from(plans).where(eq(plans.id, planId)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Plan not found' });

    const nextStatus =
      b.status === 'active' || b.status === 'inactive' || b.status === 'archived'
        ? b.status
        : b.isActive !== undefined
          ? Boolean(b.isActive)
            ? 'active'
            : 'inactive'
          : existing.status;

    const outcome = await db.transaction(async (tx) => {
      const now = new Date();
      const [updated] = await tx
        .update(plans)
        .set({
          name: typeof b.name === 'string' && b.name.trim() ? b.name.trim() : existing.name,
          planCode:
            typeof b.planCode === 'string' && b.planCode.trim()
              ? b.planCode.trim().toUpperCase()
              : existing.planCode,
          planCategory:
            typeof b.planCategory === 'string' && b.planCategory.trim()
              ? b.planCategory.trim()
              : existing.planCategory,
          description: typeof b.description === 'string' ? b.description.trim() : existing.description,
          billingCycle: typeof b.billingCycle === 'string' ? b.billingCycle : existing.billingCycle,
          priceCents: b.priceCents !== undefined ? Number(b.priceCents) : existing.priceCents,
          currency: typeof b.currency === 'string' ? b.currency : existing.currency,
          apiLimitMonthly:
            b.apiLimitMonthly !== undefined ? Number(b.apiLimitMonthly) : existing.apiLimitMonthly,
          authLimitMonthly:
            b.authLimitMonthly !== undefined ? Number(b.authLimitMonthly) : existing.authLimitMonthly,
          deviceLimit: b.deviceLimit !== undefined ? Number(b.deviceLimit) : existing.deviceLimit,
          appLimit: b.appLimit !== undefined ? Number(b.appLimit) : existing.appLimit,
          transferLimit: b.transferLimit !== undefined ? Number(b.transferLimit) : existing.transferLimit,
          enrollmentLimitMonthly:
            b.enrollmentLimitMonthly !== undefined
              ? Number(b.enrollmentLimitMonthly)
              : existing.enrollmentLimitMonthly,
          duplicateDetectionEnabled:
            b.duplicateDetectionEnabled !== undefined
              ? Boolean(b.duplicateDetectionEnabled)
              : existing.duplicateDetectionEnabled,
          voiceInstructionsEnabled:
            b.voiceInstructionsEnabled !== undefined
              ? Boolean(b.voiceInstructionsEnabled)
              : existing.voiceInstructionsEnabled,
          allowedPlatforms: Array.isArray(b.allowedPlatforms)
            ? b.allowedPlatforms.map(String)
            : existing.allowedPlatforms,
          gpsEnabled: b.gpsEnabled !== undefined ? Boolean(b.gpsEnabled) : existing.gpsEnabled,
          livenessEnabled:
            b.livenessEnabled !== undefined ? Boolean(b.livenessEnabled) : existing.livenessEnabled,
          supportLevel: typeof b.supportLevel === 'string' ? b.supportLevel : existing.supportLevel,
          otherPermissions:
            b.otherPermissions && typeof b.otherPermissions === 'object'
              ? (b.otherPermissions as Record<string, unknown>)
              : existing.otherPermissions,
          status: nextStatus,
          isActive: nextStatus === 'active',
          archivedAt: nextStatus === 'archived' ? existing.archivedAt || now : null,
          updatedAt: now,
        })
        .where(eq(plans.id, planId))
        .returning();

      const activeSubs = await tx
        .select()
        .from(subscriptions)
        .where(and(eq(subscriptions.planId, planId), eq(subscriptions.status, 'active')));
      const affectedCompanyIds = activeSubs.map((s) => s.companyId);

      if (applyScope === 'immediate' && activeSubs.length > 0) {
        const nextTier =
          updated.billingCycle === 'free'
            ? 'free'
            : updated.billingCycle === 'enterprise'
              ? 'enterprise'
              : 'paid';
        await tx
          .update(licenses)
          .set({
            tier: nextTier,
            allowedPlatforms: updated.allowedPlatforms,
            deviceLimit: updated.deviceLimit,
            apiLimitMonthly: updated.apiLimitMonthly,
            authLimitMonthly: updated.authLimitMonthly,
            enrollmentLimitMonthly: updated.enrollmentLimitMonthly,
            appLimit: updated.appLimit,
            gpsAccess: updated.gpsEnabled,
            livenessAccess: updated.livenessEnabled,
            duplicateDetectionEnabled: updated.duplicateDetectionEnabled,
            voiceInstructionsEnabled: updated.voiceInstructionsEnabled,
            customPermissions: updated.otherPermissions,
            maxTransferCount: updated.transferLimit,
            offlineEntitlementToken: null,
            offlineExpiresAt: null,
          })
          .where(inArray(licenses.companyId, affectedCompanyIds));

        await tx
          .update(subscriptions)
          .set({ updatedAt: now })
          .where(and(eq(subscriptions.planId, planId), eq(subscriptions.status, 'active')));

        if (nextTier === 'free') {
          await tx
            .update(apiKeys)
            .set({ status: 'revoked', revokedAt: now })
            .where(
              and(
                inArray(apiKeys.companyId, affectedCompanyIds),
                eq(apiKeys.environment, 'production'),
                eq(apiKeys.status, 'active')
              )
            );
        }
      } else if (applyScope === 'next_renewal' && activeSubs.length > 0) {
        for (const s of activeSubs) {
          await tx
            .update(subscriptions)
            .set({
              pendingPlanId: updated.id,
              pendingChangeEffectiveAt: s.expiresAt || now,
              pendingCustomSettings: null,
              updatedAt: now,
            })
            .where(eq(subscriptions.id, s.id));
        }
      }

      await tx.insert(planChangeHistory).values({
        planId: updated.id,
        planName: updated.name,
        actionType: 'updated',
        applyScope,
        affectedCompanyIds: applyScope === 'new_only' ? [] : affectedCompanyIds,
        changes: {
          priceCents: { from: existing.priceCents, to: updated.priceCents },
          apiLimitMonthly: { from: existing.apiLimitMonthly, to: updated.apiLimitMonthly },
          authLimitMonthly: { from: existing.authLimitMonthly, to: updated.authLimitMonthly },
          enrollmentLimitMonthly: { from: existing.enrollmentLimitMonthly, to: updated.enrollmentLimitMonthly },
          deviceLimit: { from: existing.deviceLimit, to: updated.deviceLimit },
          appLimit: { from: existing.appLimit, to: updated.appLimit },
          status: { from: existing.status, to: updated.status },
        },
        reason: typeof b.reason === 'string' ? b.reason.trim() : `Updated (${applyScope})`,
        adminUid: req.dbUser!.uid,
        adminEmail: req.dbUser!.email,
      });

      return { plan: updated, affectedCompanyIds };
    });

    if (applyScope !== 'new_only') {
      for (const cid of outcome.affectedCompanyIds) {
        await createNotification({
          companyId: cid,
          title: 'Subscription Plan Updated',
          message:
            applyScope === 'immediate'
              ? `Your active plan '${outcome.plan.name}' entitlements have been updated immediately.`
              : `Updates to plan '${outcome.plan.name}' will apply automatically at your next renewal.`,
          type: 'info',
        });
      }
    }

    await writeAuditLog({
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'PLAN_UPDATED',
      resourceType: 'plan',
      resourceId: String(planId),
      metadata: { applyScope, affectedCompaniesCount: outcome.affectedCompanyIds.length },
      ipAddress: req.ip || '',
    });

    res.json({ plan: outcome.plan, applyScope, affectedCompaniesCount: outcome.affectedCompanyIds.length });
  } catch (err) {
    console.error('Update plan error:', err);
    res.status(500).json({ error: 'Failed to update plan' });
  }
});

adminRouter.post('/plans/:id/duplicate', async (req: AuthRequest, res) => {
  try {
    const planId = Number(req.params.id);
    const [existing] = await db.select().from(plans).where(eq(plans.id, planId)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Plan not found' });

    const suffix = Date.now().toString(36).toUpperCase().slice(-4);
    const [duplicated] = await db
      .insert(plans)
      .values({
        name: `${existing.name} (Copy)`,
        planCode: `${existing.planCode || 'PLN'}-COPY-${suffix}`,
        planCategory: existing.planCategory,
        slug: `${existing.slug}-copy-${Date.now().toString(36)}`,
        description: existing.description,
        billingCycle: existing.billingCycle,
        priceCents: existing.priceCents,
        currency: existing.currency,
        apiLimitMonthly: existing.apiLimitMonthly,
        authLimitMonthly: existing.authLimitMonthly,
        deviceLimit: existing.deviceLimit,
        appLimit: existing.appLimit,
        allowedPlatforms: existing.allowedPlatforms,
        gpsEnabled: existing.gpsEnabled,
        livenessEnabled: existing.livenessEnabled,
        duplicateDetectionEnabled: existing.duplicateDetectionEnabled,
        voiceInstructionsEnabled: existing.voiceInstructionsEnabled,
        enrollmentLimitMonthly: existing.enrollmentLimitMonthly,
        transferLimit: existing.transferLimit,
        supportLevel: existing.supportLevel,
        otherPermissions: existing.otherPermissions,
        status: 'inactive',
        isActive: false,
      })
      .returning();

    await db.insert(planChangeHistory).values({
      planId: duplicated.id,
      planName: duplicated.name,
      actionType: 'duplicated',
      applyScope: 'new_only',
      affectedCompanyIds: [],
      changes: { sourcePlanId: existing.id, sourcePlanName: existing.name },
      reason: `Duplicated from plan #${existing.id}`,
      adminUid: req.dbUser!.uid,
      adminEmail: req.dbUser!.email,
    });

    res.status(201).json({ plan: duplicated });
  } catch (err) {
    console.error('Duplicate plan error:', err);
    res.status(500).json({ error: 'Failed to duplicate plan' });
  }
});

adminRouter.post('/plans/:id/status', async (req: AuthRequest, res) => {
  try {
    const planId = Number(req.params.id);
    const { status, reason } = req.body as {
      status?: 'active' | 'inactive' | 'archived';
      reason?: string;
    };
    if (!status || !['active', 'inactive', 'archived'].includes(status)) {
      return res.status(400).json({ error: 'Valid status (active, inactive, archived) is required.' });
    }
    const [existing] = await db.select().from(plans).where(eq(plans.id, planId)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Plan not found' });

    const now = new Date();
    const [updated] = await db
      .update(plans)
      .set({
        status,
        isActive: status === 'active',
        archivedAt: status === 'archived' ? now : null,
        updatedAt: now,
      })
      .where(eq(plans.id, planId))
      .returning();

    const actionType =
      status === 'active'
        ? existing.status === 'archived'
          ? 'restored'
          : 'activated'
        : status === 'archived'
          ? 'archived'
          : 'deactivated';

    await db.insert(planChangeHistory).values({
      planId: updated.id,
      planName: updated.name,
      actionType,
      applyScope: 'new_only',
      affectedCompanyIds: [],
      changes: { fromStatus: existing.status, toStatus: status },
      reason: (reason || `Plan ${actionType}`).trim(),
      adminUid: req.dbUser!.uid,
      adminEmail: req.dbUser!.email,
    });

    await writeAuditLog({
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: `PLAN_${actionType.toUpperCase()}`,
      resourceType: 'plan',
      resourceId: String(planId),
      ipAddress: req.ip || '',
    });

    res.json({ plan: updated });
  } catch (err) {
    console.error('Update plan status error:', err);
    res.status(500).json({ error: 'Failed to update plan status' });
  }
});

adminRouter.delete('/plans/:id', async (req: AuthRequest, res) => {
  try {
    const planId = Number(req.params.id);
    const [existing] = await db.select().from(plans).where(eq(plans.id, planId)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Plan not found' });

    const [subCount, activeSubCount, payCount] = await Promise.all([
      db.select({ c: count() }).from(subscriptions).where(eq(subscriptions.planId, planId)),
      db
        .select({ c: count() })
        .from(subscriptions)
        .where(and(eq(subscriptions.planId, planId), eq(subscriptions.status, 'active'))),
      db.select({ c: count() }).from(payments).where(eq(payments.planId, planId)),
    ]);

    const totalSubs = Number(subCount[0]?.c ?? 0);
    const activeSubs = Number(activeSubCount[0]?.c ?? 0);
    const payRefs = Number(payCount[0]?.c ?? 0);

    if (totalSubs > 0 || payRefs > 0) {
      return res.status(409).json({
        canDelete: false,
        activeSubscribers: activeSubs,
        historicalSubscribers: totalSubs,
        paymentRecords: payRefs,
        error: `Cannot permanently delete '${existing.name}' because ${activeSubs} active subscription(s), ${totalSubs} historical subscription(s), or ${payRefs} payment record(s) reference it. Deactivate or Archive the plan instead.`,
      });
    }

    await db.delete(plans).where(eq(plans.id, planId));

    await db.insert(planChangeHistory).values({
      planId,
      planName: existing.name,
      actionType: 'deleted',
      applyScope: 'new_only',
      affectedCompanyIds: [],
      changes: { planCode: existing.planCode },
      reason: 'Permanently deleted unused plan',
      adminUid: req.dbUser!.uid,
      adminEmail: req.dbUser!.email,
    });

    await writeAuditLog({
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'PLAN_DELETED',
      resourceType: 'plan',
      resourceId: String(planId),
      ipAddress: req.ip || '',
    });

    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete plan error:', err);
    res.status(500).json({ error: 'Failed to delete plan' });
  }
});

// Payment method configuration
adminRouter.get('/payment-methods', async (_req, res) => {
  const rows = await db.select().from(paymentMethods);
  res.json({ paymentMethods: rows });
});

adminRouter.post('/payment-methods', async (req: AuthRequest, res) => {
  try {
    const b = req.body as Record<string, unknown>;
    if (typeof b.type !== 'string' || typeof b.label !== 'string' || typeof b.accountIdentifier !== 'string') {
      return res.status(400).json({ error: 'type, label, and accountIdentifier are required.' });
    }
    const [created] = await db
      .insert(paymentMethods)
      .values({
        type: b.type,
        label: b.label.trim(),
        accountIdentifier: b.accountIdentifier.trim(),
        qrImageUrl: typeof b.qrImageUrl === 'string' ? b.qrImageUrl : '',
        instructions: typeof b.instructions === 'string' ? b.instructions.trim() : '',
        currency: typeof b.currency === 'string' ? b.currency : 'USD',
        minAmountCents: Number(b.minAmountCents || 100),
        enabled: b.enabled !== undefined ? Boolean(b.enabled) : true,
      })
      .returning();
    res.status(201).json({ paymentMethod: created });
  } catch (err) {
    console.error('Create payment method error:', err);
    res.status(500).json({ error: 'Failed to create payment method' });
  }
});

adminRouter.patch('/payment-methods/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body as Record<string, unknown>;
    const [existing] = await db.select().from(paymentMethods).where(eq(paymentMethods.id, id)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Payment method not found' });

    const [updated] = await db
      .update(paymentMethods)
      .set({
        label: typeof b.label === 'string' ? b.label.trim() : existing.label,
        accountIdentifier:
          typeof b.accountIdentifier === 'string'
            ? b.accountIdentifier.trim()
            : existing.accountIdentifier,
        qrImageUrl: typeof b.qrImageUrl === 'string' ? b.qrImageUrl : existing.qrImageUrl,
        instructions:
          typeof b.instructions === 'string' ? b.instructions.trim() : existing.instructions,
        currency: typeof b.currency === 'string' ? b.currency : existing.currency,
        minAmountCents:
          b.minAmountCents !== undefined ? Number(b.minAmountCents) : existing.minAmountCents,
        enabled: b.enabled !== undefined ? Boolean(b.enabled) : existing.enabled,
        updatedAt: new Date(),
      })
      .where(eq(paymentMethods.id, id))
      .returning();
    res.json({ paymentMethod: updated });
  } catch (err) {
    console.error('Update payment method error:', err);
    res.status(500).json({ error: 'Failed to update payment method' });
  }
});

// License management
adminRouter.get('/licenses', async (_req, res) => {
  try {
    const rows = await db
      .select({
        license: licenses,
        companyName: companies.name,
        appName: applications.name,
        appIdentifier: applications.bundleId,
      })
      .from(licenses)
      .innerJoin(companies, eq(licenses.companyId, companies.id))
      .innerJoin(applications, eq(licenses.appId, applications.id))
      .orderBy(desc(licenses.createdAt));

    res.json({
      licenses: rows.map((r) => ({
        ...r.license,
        companyName: r.companyName,
        appName: r.appName,
        appIdentifier: r.appIdentifier,
      })),
    });
  } catch (err) {
    console.error('Admin licenses error:', err);
    res.status(500).json({ error: 'Failed to load licenses' });
  }
});

adminRouter.post('/licenses/:id/status', async (req: AuthRequest, res) => {
  try {
    const licenseId = Number(req.params.id);
    const { status, revokedReason, extendDays } = req.body as {
      status?: 'active' | 'suspended' | 'revoked' | 'expired';
      revokedReason?: string;
      extendDays?: number;
    };

    const [existing] = await db.select().from(licenses).where(eq(licenses.id, licenseId)).limit(1);
    if (!existing) return res.status(404).json({ error: 'License not found' });

    let nextExpires = existing.expiresAt;
    if (typeof extendDays === 'number' && extendDays > 0) {
      const base =
        existing.expiresAt && new Date(existing.expiresAt) > new Date()
          ? new Date(existing.expiresAt)
          : new Date();
      base.setDate(base.getDate() + extendDays);
      nextExpires = base;
    }

    const [updated] = await db
      .update(licenses)
      .set({
        status: status || existing.status,
        revokedReason: revokedReason !== undefined ? revokedReason : existing.revokedReason,
        expiresAt: nextExpires,
      })
      .where(eq(licenses.id, licenseId))
      .returning();

    await writeAuditLog({
      companyId: updated.companyId,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: `LICENSE_STATUS_${updated.status.toUpperCase()}`,
      resourceType: 'license',
      resourceId: String(licenseId),
      metadata: { revokedReason: updated.revokedReason, extendDays },
      ipAddress: req.ip || '',
    });

    res.json({ license: updated });
  } catch (err) {
    console.error('License status update error:', err);
    res.status(500).json({ error: 'Failed to update license status' });
  }
});

// Face Verification Monitoring & Global Analytics
adminRouter.get('/verifications', async (req, res) => {
  try {
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    const [sessions, compList, appList] = await Promise.all([
      db.select().from(authSessions).orderBy(desc(authSessions.createdAt)).limit(300),
      db.select().from(companies),
      db.select().from(applications),
    ]);
    const compMap = new Map(compList.map((c) => [c.id, c.name]));
    const appMap = new Map(appList.map((a) => [a.id, a.name]));

    let rows = sessions.map((s) => ({
      ...s,
      companyName: compMap.get(s.companyId) || `Company #${s.companyId}`,
      appName: appMap.get(s.appId) || `App #${s.appId}`,
    }));
    if (statusFilter !== 'all') rows = rows.filter((r) => r.status === statusFilter);
    if (search) {
      rows = rows.filter(
        (r) =>
          r.externalUserId.toLowerCase().includes(search) ||
          r.companyName.toLowerCase().includes(search) ||
          r.appName.toLowerCase().includes(search) ||
          r.requestId.toLowerCase().includes(search) ||
          r.errorCode.toLowerCase().includes(search)
      );
    }
    res.json({ verifications: rows });
  } catch (err) {
    console.error('Admin verifications error:', err);
    res.status(500).json({ error: 'Failed to load verification sessions' });
  }
});

adminRouter.get('/analytics', async (_req, res) => {
  try {
    const [usage, compList, sessions] = await Promise.all([
      db.select().from(usageRecords),
      db.select().from(companies),
      db.select().from(authSessions).orderBy(desc(authSessions.createdAt)).limit(500),
    ]);
    const compMap = new Map(compList.map((c) => [c.id, c.name]));

    const byCompany = compList.map((c) => {
      const rows = usage.filter((u) => u.companyId === c.id);
      return {
        companyId: c.id,
        companyName: c.name,
        apiCalls: rows.reduce((s, r) => s + r.apiCalls, 0),
        authSuccess: rows.reduce((s, r) => s + r.authSuccessCount, 0),
        authFail: rows.reduce((s, r) => s + r.authFailCount, 0),
        enrolls: rows.reduce((s, r) => s + r.enrollCount, 0),
      };
    });

    const platformCounts: Record<string, number> = {};
    for (const s of sessions) {
      platformCounts[s.platform] = (platformCounts[s.platform] || 0) + 1;
    }

    res.json({
      byCompany,
      byPlatform: Object.entries(platformCounts).map(([platform, count]) => ({ platform, count })),
      usageRecords: usage.map((u) => ({
        ...u,
        companyName: compMap.get(u.companyId) || `Company #${u.companyId}`,
      })),
    });
  } catch (err) {
    console.error('Admin analytics error:', err);
    res.status(500).json({ error: 'Failed to load global analytics' });
  }
});

// Duplicate Face Alerts (Owner sees full details across same_client and cross_client alerts)
adminRouter.get('/duplicate-alerts', async (_req, res) => {
  try {
    const [events, compList, appList] = await Promise.all([
      db.select().from(duplicateDetectionEvents).orderBy(desc(duplicateDetectionEvents.createdAt)).limit(200),
      db.select().from(companies),
      db.select().from(applications),
    ]);
    const compMap = new Map(compList.map((c) => [c.id, c.name]));
    const appMap = new Map(appList.map((a) => [a.id, a.name]));

    res.json({
      alerts: events.map((e) => ({
        ...e,
        companyName: compMap.get(e.companyId) || `Company #${e.companyId}`,
        appName: appMap.get(e.appId) || `App #${e.appId}`,
        matchedCompanyName: compMap.get(e.matchedCompanyId) || `Company #${e.matchedCompanyId}`,
        matchedAppName: appMap.get(e.matchedAppId) || `App #${e.matchedAppId}`,
      })),
    });
  } catch (err) {
    console.error('Admin duplicate alerts error:', err);
    res.status(500).json({ error: 'Failed to load duplicate alerts' });
  }
});

adminRouter.patch('/duplicate-alerts/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const { reviewStatus, reviewerNotes } = req.body as {
      reviewStatus?: 'open' | 'reviewed' | 'resolved';
      reviewerNotes?: string;
    };
    const [updated] = await db
      .update(duplicateDetectionEvents)
      .set({
        reviewStatus:
          reviewStatus === 'open' || reviewStatus === 'reviewed' || reviewStatus === 'resolved'
            ? reviewStatus
            : 'reviewed',
        reviewerNotes: reviewerNotes !== undefined ? reviewerNotes.trim() : undefined,
      })
      .where(eq(duplicateDetectionEvents.id, id))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Duplicate alert not found' });

    await writeAuditLog({
      companyId: updated.companyId,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'DUPLICATE_ALERT_REVIEWED',
      resourceType: 'duplicate_event',
      resourceId: String(id),
      metadata: { reviewStatus: updated.reviewStatus },
      ipAddress: req.ip || '',
    });
    res.json({ alert: updated });
  } catch (err) {
    console.error('Update duplicate alert error:', err);
    res.status(500).json({ error: 'Failed to update duplicate alert' });
  }
});

// Verification & Biometric Deletion Request Management
adminRouter.get('/deletion-requests', async (_req, res) => {
  try {
    const [reqs, compList, appList, auditRows] = await Promise.all([
      db
        .select()
        .from(verificationDeletionRequests)
        .orderBy(desc(verificationDeletionRequests.createdAt))
        .limit(200),
      db.select().from(companies),
      db.select().from(applications),
      db.select().from(deletionAuditLogs).orderBy(desc(deletionAuditLogs.createdAt)).limit(300),
    ]);
    const compMap = new Map(compList.map((c) => [c.id, c.name]));
    const appMap = new Map(appList.map((a) => [a.id, a.name]));

    res.json({
      requests: reqs.map((r) => ({
        ...r,
        companyName: compMap.get(r.companyId) || `Company #${r.companyId}`,
        appName: appMap.get(r.appId) || `App #${r.appId}`,
        auditTrail: auditRows.filter((a) => a.deletionRequestId === r.id),
      })),
    });
  } catch (err) {
    console.error('Admin deletion requests error:', err);
    res.status(500).json({ error: 'Failed to load deletion requests' });
  }
});

adminRouter.post('/deletion-requests/:id/review', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const { action, adminResponse, rejectionReason, eraseBiometricTemplate } = req.body as {
      action?: 'under_review' | 'approve' | 'reject' | 'complete';
      adminResponse?: string;
      rejectionReason?: string;
      eraseBiometricTemplate?: boolean;
    };

    if (!action || !['under_review', 'approve', 'reject', 'complete'].includes(action)) {
      return res.status(400).json({ error: 'Invalid review action.' });
    }
    if (action === 'reject' && (!rejectionReason || rejectionReason.trim().length < 3)) {
      return res.status(400).json({ error: 'A clear rejection reason is mandatory when rejecting a request.' });
    }

    const result = await db.transaction(async (tx) => {
      const [reqRow] = await tx
        .select()
        .from(verificationDeletionRequests)
        .where(eq(verificationDeletionRequests.id, id))
        .limit(1);
      if (!reqRow) throw new Error('NOT_FOUND');

      const now = new Date();
      let templatesDeletedCount = 0;

      if (action === 'approve' || action === 'complete') {
        const shouldEraseTemplate = eraseBiometricTemplate !== false;
        if (shouldEraseTemplate) {
          const delTpl = await tx
            .delete(faceTemplates)
            .where(
              and(
                eq(faceTemplates.companyId, reqRow.companyId),
                eq(faceTemplates.externalUserId, reqRow.externalUserId)
              )
            )
            .returning({ id: faceTemplates.id });
          templatesDeletedCount = delTpl.length;
        }

        // Scrub sensitive telemetry on linked session if present, preserving billing/usage & minimal record
        if (reqRow.sessionId) {
          await tx
            .update(authSessions)
            .set({
              gpsLat: null,
              gpsLng: null,
              gpsAccuracyM: null,
              ipAddress: 'REDACTED',
              failureReason: 'Erased via approved deletion request',
            })
            .where(eq(authSessions.id, reqRow.sessionId));
        }
      }

      const nextStatus =
        action === 'under_review'
          ? 'under_review'
          : action === 'reject'
            ? 'rejected'
            : action === 'complete' || action === 'approve'
              ? 'completed'
              : 'approved';

      const [updated] = await tx
        .update(verificationDeletionRequests)
        .set({
          status: nextStatus,
          adminResponse: (adminResponse || '').trim() || reqRow.adminResponse,
          rejectionReason: action === 'reject' ? rejectionReason!.trim() : '',
          reviewedByUid: req.dbUser!.uid,
          reviewedAt: now,
          completedAt: nextStatus === 'completed' ? now : null,
          updatedAt: now,
        })
        .where(eq(verificationDeletionRequests.id, id))
        .returning();

      await tx.insert(deletionAuditLogs).values({
        deletionRequestId: id,
        companyId: reqRow.companyId,
        actorUid: req.dbUser!.uid,
        actorRole: req.dbUser!.role,
        action: `DELETION_REQUEST_${nextStatus.toUpperCase()}`,
        details: {
          requestCode: reqRow.requestCode,
          templatesDeletedCount,
          rejectionReason: action === 'reject' ? rejectionReason!.trim() : undefined,
        },
      });

      return { updated, templatesDeletedCount };
    });

    await createNotification({
      companyId: result.updated.companyId,
      title: `Deletion Request ${result.updated.status.toUpperCase()}`,
      message:
        result.updated.status === 'rejected'
          ? `Deletion request ${result.updated.requestCode} was rejected: ${result.updated.rejectionReason}`
          : `Deletion request ${result.updated.requestCode} for ${result.updated.externalUserId} is ${result.updated.status}.`,
      type: result.updated.status === 'rejected' ? 'warning' : 'success',
    });

    await writeAuditLog({
      companyId: result.updated.companyId,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: `ADMIN_DELETION_${result.updated.status.toUpperCase()}`,
      resourceType: 'deletion_request',
      resourceId: result.updated.requestCode,
      metadata: { templatesDeletedCount: result.templatesDeletedCount },
      ipAddress: req.ip || '',
    });

    res.json(result);
  } catch (err: unknown) {
    const code = err instanceof Error ? err.message : '';
    if (code === 'NOT_FOUND') return res.status(404).json({ error: 'Deletion request not found' });
    console.error('Review deletion request error:', err);
    res.status(500).json({ error: 'Failed to process deletion request' });
  }
});

// Devices & GPS Oversight
adminRouter.get('/devices', async (_req, res) => {
  try {
    const [devRows, compList, appList] = await Promise.all([
      db.select().from(devices).orderBy(desc(devices.lastSeenAt)).limit(200),
      db.select().from(companies),
      db.select().from(applications),
    ]);
    const compMap = new Map(compList.map((c) => [c.id, c.name]));
    const appMap = new Map(appList.map((a) => [a.id, a.name]));
    res.json({
      devices: devRows.map((d) => ({
        ...d,
        companyName: compMap.get(d.companyId) || `Company #${d.companyId}`,
        appName: appMap.get(d.appId) || `App #${d.appId}`,
      })),
    });
  } catch (err) {
    console.error('Admin devices error:', err);
    res.status(500).json({ error: 'Failed to load devices' });
  }
});

adminRouter.post('/devices/:id/revoke', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const { isBlocked } = req.body as { isBlocked?: boolean };
    const [updated] = await db
      .update(devices)
      .set({ isBlocked: isBlocked !== undefined ? Boolean(isBlocked) : true })
      .where(eq(devices.id, id))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Device not found' });
    res.json({ device: updated });
  } catch (err) {
    console.error('Admin device toggle error:', err);
    res.status(500).json({ error: 'Failed to update device status' });
  }
});

// Security Events Console
adminRouter.get('/security-events', async (_req, res) => {
  try {
    const [rows, compList] = await Promise.all([
      db.select().from(securityEvents).orderBy(desc(securityEvents.createdAt)).limit(200),
      db.select().from(companies),
    ]);
    const compMap = new Map(compList.map((c) => [c.id, c.name]));
    res.json({
      events: rows.map((r) => ({
        ...r,
        companyName: r.companyId ? compMap.get(r.companyId) || `Company #${r.companyId}` : 'Platform',
      })),
    });
  } catch (err) {
    console.error('Admin security events error:', err);
    res.status(500).json({ error: 'Failed to load security events' });
  }
});

adminRouter.patch('/security-events/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const { resolved } = req.body as { resolved?: boolean };
  const [updated] = await db
    .update(securityEvents)
    .set({ resolved: resolved !== undefined ? Boolean(resolved) : true })
    .where(eq(securityEvents.id, id))
    .returning();
  if (!updated) return res.status(404).json({ error: 'Security event not found' });
  res.json({ event: updated });
});

// Owner-only Admin User Provisioning (explicitly replaces any public self-claim mechanism)
adminRouter.get('/admin-users', async (_req, res) => {
  const rows = await db.select().from(users).orderBy(desc(users.createdAt)).limit(200);
  res.json({
    users: rows.map((u) => ({
      id: u.id,
      uid: u.uid,
      email: u.email,
      displayName: u.displayName,
      role: u.role,
      status: u.status,
      totpEnabled: u.totpEnabled,
      createdAt: u.createdAt,
    })),
  });
});

adminRouter.post('/admin-users', async (req: AuthRequest, res) => {
  try {
    const { userId, role, status } = req.body as {
      userId?: number;
      role?: 'super_admin' | 'company_owner' | 'developer';
      status?: 'active' | 'suspended' | 'blocked';
    };
    if (!userId) return res.status(400).json({ error: 'userId is required.' });
    const [target] = await db.select().from(users).where(eq(users.id, Number(userId))).limit(1);
    if (!target) return res.status(404).json({ error: 'User not found.' });
    if (target.id === req.dbUser!.id && role && role !== 'super_admin') {
      return res.status(400).json({ error: 'You cannot demote your own active Owner account.' });
    }

    const [updated] = await db
      .update(users)
      .set({
        role: role || target.role,
        status: status || target.status,
        updatedAt: new Date(),
      })
      .where(eq(users.id, target.id))
      .returning();

    await recordSecurityEvent({
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      eventType: 'ADMIN_USER_ROLE_CHANGED',
      severity: 'high',
      description: `Owner updated user '${updated.email}' role=${updated.role}, status=${updated.status}.`,
      ipAddress: req.ip || '',
    });

    res.json({
      user: {
        id: updated.id,
        uid: updated.uid,
        email: updated.email,
        displayName: updated.displayName,
        role: updated.role,
        status: updated.status,
        totpEnabled: updated.totpEnabled,
      },
    });
  } catch (err) {
    console.error('Update admin user error:', err);
    res.status(500).json({ error: 'Failed to update user role/status' });
  }
});

adminRouter.get('/audit-logs', async (_req, res) => {
  try {
    const rows = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(200);
    res.json({ auditLogs: rows });
  } catch (err) {
    console.error('Audit logs error:', err);
    res.status(500).json({ error: 'Failed to load audit logs' });
  }
});

// Super Admin API Key Oversight & Revocation (never exposes keyHash)
adminRouter.get('/api-keys', async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: apiKeys.id,
        companyId: apiKeys.companyId,
        companyName: companies.name,
        appId: apiKeys.appId,
        appName: applications.name,
        isActiveBinding: applications.isActiveBinding,
        name: apiKeys.name,
        environment: apiKeys.environment,
        keyPrefix: apiKeys.keyPrefix,
        status: apiKeys.status,
        lastUsedAt: apiKeys.lastUsedAt,
        expiresAt: apiKeys.expiresAt,
        revokedAt: apiKeys.revokedAt,
        createdAt: apiKeys.createdAt,
      })
      .from(apiKeys)
      .innerJoin(companies, eq(apiKeys.companyId, companies.id))
      .innerJoin(applications, eq(apiKeys.appId, applications.id))
      .orderBy(desc(apiKeys.createdAt));
    res.json({ apiKeys: rows });
  } catch (err) {
    console.error('Admin API keys error:', err);
    res.status(500).json({ error: 'Failed to load API keys' });
  }
});

adminRouter.post('/api-keys/:id/revoke', async (req: AuthRequest, res) => {
  try {
    const keyId = Number(req.params.id);
    const [updated] = await db
      .update(apiKeys)
      .set({ status: 'revoked', revokedAt: new Date() })
      .where(eq(apiKeys.id, keyId))
      .returning({
        id: apiKeys.id,
        companyId: apiKeys.companyId,
        status: apiKeys.status,
      });
    if (!updated) return res.status(404).json({ error: 'API key not found' });

    await writeAuditLog({
      companyId: updated.companyId,
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'ADMIN_API_KEY_REVOKED',
      resourceType: 'api_key',
      resourceId: String(keyId),
      ipAddress: req.ip || '',
    });

    res.json({ revoked: true });
  } catch (err) {
    console.error('Admin revoke key error:', err);
    res.status(500).json({ error: 'Failed to revoke API key' });
  }
});

// Super Admin Testing Lab, Duplicate & Transfer Governance Defaults
adminRouter.get('/settings', async (_req, res) => {
  try {
    const [row] = await db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'testing_lab_config'))
      .limit(1);
    res.json({
      config: { ...DEFAULT_TESTING_LAB_CONFIG, ...(row?.value || {}) },
      ownerOrganization: 'INCORRUPT PRIVATE LIMITED',
    });
  } catch (err) {
    console.error('Admin get settings error:', err);
    res.status(500).json({ error: 'Failed to fetch platform settings' });
  }
});

adminRouter.patch('/settings', async (req: AuthRequest, res) => {
  try {
    const body = req.body as Record<string, unknown>;
    const [existing] = await db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'testing_lab_config'))
      .limit(1);

    const prev = { ...DEFAULT_TESTING_LAB_CONFIG, ...(existing?.value || {}) };
    const nextConfig: Record<string, unknown> = {
      defaultVoiceLanguage:
        body.defaultVoiceLanguage === 'en' ||
        body.defaultVoiceLanguage === 'hi' ||
        body.defaultVoiceLanguage === 'hinglish'
          ? body.defaultVoiceLanguage
          : prev.defaultVoiceLanguage,
      voiceEnabledByDefault:
        body.voiceEnabledByDefault !== undefined
          ? Boolean(body.voiceEnabledByDefault)
          : prev.voiceEnabledByDefault,
      defaultChallenges:
        Array.isArray(body.defaultChallenges) && body.defaultChallenges.length > 0
          ? body.defaultChallenges.map(String)
          : prev.defaultChallenges,
      defaultMatchThreshold:
        typeof body.defaultMatchThreshold === 'number' &&
        body.defaultMatchThreshold >= 0.5 &&
        body.defaultMatchThreshold <= 0.98
          ? body.defaultMatchThreshold
          : prev.defaultMatchThreshold,
      duplicateSimilarityThreshold:
        typeof body.duplicateSimilarityThreshold === 'number' &&
        body.duplicateSimilarityThreshold >= 0.6 &&
        body.duplicateSimilarityThreshold <= 0.98
          ? body.duplicateSimilarityThreshold
          : prev.duplicateSimilarityThreshold,
      crossClientDuplicateThreshold:
        typeof body.crossClientDuplicateThreshold === 'number' &&
        body.crossClientDuplicateThreshold >= 0.6 &&
        body.crossClientDuplicateThreshold <= 0.98
          ? body.crossClientDuplicateThreshold
          : prev.crossClientDuplicateThreshold,
      gpsDefaultEnabled:
        body.gpsDefaultEnabled !== undefined ? Boolean(body.gpsDefaultEnabled) : prev.gpsDefaultEnabled,
      gpsDefaultRequired:
        body.gpsDefaultRequired !== undefined
          ? Boolean(body.gpsDefaultRequired)
          : prev.gpsDefaultRequired,
      gpsDefaultRadiusM:
        typeof body.gpsDefaultRadiusM === 'number' && body.gpsDefaultRadiusM >= 10
          ? Math.floor(body.gpsDefaultRadiusM)
          : prev.gpsDefaultRadiusM,
      gpsAccuracyThresholdM:
        typeof body.gpsAccuracyThresholdM === 'number' && body.gpsAccuracyThresholdM >= 10
          ? Math.floor(body.gpsAccuracyThresholdM)
          : prev.gpsAccuracyThresholdM,
      maxChallengeRetries:
        typeof body.maxChallengeRetries === 'number' && body.maxChallengeRetries >= 0
          ? Math.floor(body.maxChallengeRetries)
          : prev.maxChallengeRetries,
      challengeTimeoutMs:
        typeof body.challengeTimeoutMs === 'number' && body.challengeTimeoutMs >= 3000
          ? Math.floor(body.challengeTimeoutMs)
          : prev.challengeTimeoutMs,
      maxAppLimitFree: 1,
      maxDeviceLimitFree:
        typeof body.maxDeviceLimitFree === 'number' && body.maxDeviceLimitFree >= 1
          ? Math.floor(body.maxDeviceLimitFree)
          : prev.maxDeviceLimitFree,
      transfersEnabled:
        body.transfersEnabled !== undefined ? Boolean(body.transfersEnabled) : prev.transfersEnabled,
      transferCooldownHours:
        typeof body.transferCooldownHours === 'number' && body.transferCooldownHours >= 0
          ? Math.floor(body.transferCooldownHours)
          : prev.transferCooldownHours,
      maxTransferCount:
        typeof body.maxTransferCount === 'number' && body.maxTransferCount >= 0
          ? Math.floor(body.maxTransferCount)
          : prev.maxTransferCount,
      transferManualApproval:
        body.transferManualApproval !== undefined
          ? Boolean(body.transferManualApproval)
          : prev.transferManualApproval,
    };

    await db
      .insert(platformSettings)
      .values({
        key: 'testing_lab_config',
        value: nextConfig,
        updatedByUid: req.dbUser!.uid,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: {
          value: nextConfig,
          updatedByUid: req.dbUser!.uid,
          updatedAt: new Date(),
        },
      });

    await writeAuditLog({
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'PLATFORM_SETTINGS_UPDATED',
      resourceType: 'platform_settings',
      resourceId: 'testing_lab_config',
      metadata: nextConfig,
      ipAddress: req.ip || '',
    });

    res.json({ config: nextConfig });
  } catch (err) {
    console.error('Admin update settings error:', err);
    res.status(500).json({ error: 'Failed to update platform settings' });
  }
});

// SDK Versions governance
adminRouter.get('/sdk-versions', async (_req, res) => {
  const rows = await db.select().from(sdkVersions).orderBy(desc(sdkVersions.releasedAt));
  res.json({ sdkVersions: rows });
});

adminRouter.patch('/sdk-versions/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const { version, minCompatibleVersion, changelog, isLatest } = req.body as Record<string, unknown>;
    const [existing] = await db.select().from(sdkVersions).where(eq(sdkVersions.id, id)).limit(1);
    if (!existing) return res.status(404).json({ error: 'SDK version not found' });

    const [updated] = await db
      .update(sdkVersions)
      .set({
        version: typeof version === 'string' && version.trim() ? version.trim() : existing.version,
        minCompatibleVersion:
          typeof minCompatibleVersion === 'string' && minCompatibleVersion.trim()
            ? minCompatibleVersion.trim()
            : existing.minCompatibleVersion,
        changelog: typeof changelog === 'string' ? changelog : existing.changelog,
        isLatest: isLatest !== undefined ? Boolean(isLatest) : existing.isLatest,
      })
      .where(eq(sdkVersions.id, id))
      .returning();

    res.json({ sdkVersion: updated });
  } catch (err) {
    console.error('Update SDK version error:', err);
    res.status(500).json({ error: 'Failed to update SDK version' });
  }
});

// Company Profile & Public Contact Settings Management
adminRouter.get('/company-profile', async (_req, res) => {
  try {
    const [profile] = await db.select().from(platformCompanyProfile).orderBy(platformCompanyProfile.id).limit(1);
    res.json({ profile: profile || null });
  } catch (err) {
    console.error('Admin get company profile error:', err);
    res.status(500).json({ error: 'Failed to load company profile settings' });
  }
});

adminRouter.patch('/company-profile', async (req: AuthRequest, res) => {
  try {
    const b = req.body as Record<string, unknown>;
    const cleanGst = typeof b.gstNumber === 'string' ? b.gstNumber.trim().toUpperCase() : undefined;
    if (cleanGst && !GSTIN_REGEX.test(cleanGst)) {
      return res.status(400).json({
        error: 'Invalid GSTIN format. Leave blank if omitted or enter a valid 15-character GSTIN.',
      });
    }
    const cleanOfficialEmail = typeof b.officialEmail === 'string' ? b.officialEmail.trim() : undefined;
    const cleanSupportEmail = typeof b.supportEmail === 'string' ? b.supportEmail.trim() : undefined;
    if (cleanOfficialEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanOfficialEmail)) {
      return res.status(400).json({ error: 'Invalid Official Email format.' });
    }
    if (cleanSupportEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanSupportEmail)) {
      return res.status(400).json({ error: 'Invalid Support Email format.' });
    }

    const [existing] = await db.select().from(platformCompanyProfile).orderBy(platformCompanyProfile.id).limit(1);
    const now = new Date();

    if (!existing) {
      const [created] = await db
        .insert(platformCompanyProfile)
        .values({
          companyName:
            typeof b.companyName === 'string' && b.companyName.trim()
              ? b.companyName.trim()
              : 'INCORRUPT PRIVATE LIMITED',
          companyLogoUrl: typeof b.companyLogoUrl === 'string' ? b.companyLogoUrl.trim() : '',
          gstNumber: cleanGst || '',
          cinNumber: typeof b.cinNumber === 'string' ? b.cinNumber.trim().toUpperCase() : '',
          registeredOfficeAddress:
            typeof b.registeredOfficeAddress === 'string' ? b.registeredOfficeAddress.trim() : '',
          businessContactNumber:
            typeof b.businessContactNumber === 'string' ? b.businessContactNumber.trim() : '',
          whatsappNumber: typeof b.whatsappNumber === 'string' ? b.whatsappNumber.trim() : '',
          defaultWhatsappMessage:
            typeof b.defaultWhatsappMessage === 'string' ? b.defaultWhatsappMessage.trim() : '',
          officialEmail: cleanOfficialEmail || '',
          supportEmail: cleanSupportEmail || '',
          websiteUrl: typeof b.websiteUrl === 'string' ? b.websiteUrl.trim() : '',
          businessHours: typeof b.businessHours === 'string' ? b.businessHours.trim() : '',
          contactPersonName:
            typeof b.contactPersonName === 'string' ? b.contactPersonName.trim() : '',
          companyDescription:
            typeof b.companyDescription === 'string' ? b.companyDescription.trim() : '',
          updatedByUid: req.dbUser!.uid,
          updatedAt: now,
        })
        .returning();

      await writeAuditLog({
        actorUid: req.dbUser!.uid,
        actorEmail: req.dbUser!.email,
        actorRole: req.dbUser!.role,
        action: 'COMPANY_PROFILE_CREATED',
        resourceType: 'platform_company_profile',
        resourceId: String(created.id),
        metadata: { companyName: created.companyName },
        ipAddress: req.ip || '',
      });

      return res.json({ profile: created });
    }

    const [updated] = await db
      .update(platformCompanyProfile)
      .set({
        companyName:
          typeof b.companyName === 'string' && b.companyName.trim()
            ? b.companyName.trim()
            : existing.companyName,
        companyLogoUrl:
          typeof b.companyLogoUrl === 'string' ? b.companyLogoUrl.trim() : existing.companyLogoUrl,
        gstNumber: cleanGst !== undefined ? cleanGst : existing.gstNumber,
        cinNumber:
          typeof b.cinNumber === 'string' ? b.cinNumber.trim().toUpperCase() : existing.cinNumber,
        registeredOfficeAddress:
          typeof b.registeredOfficeAddress === 'string'
            ? b.registeredOfficeAddress.trim()
            : existing.registeredOfficeAddress,
        businessContactNumber:
          typeof b.businessContactNumber === 'string'
            ? b.businessContactNumber.trim()
            : existing.businessContactNumber,
        whatsappNumber:
          typeof b.whatsappNumber === 'string' ? b.whatsappNumber.trim() : existing.whatsappNumber,
        defaultWhatsappMessage:
          typeof b.defaultWhatsappMessage === 'string'
            ? b.defaultWhatsappMessage.trim()
            : existing.defaultWhatsappMessage,
        officialEmail:
          cleanOfficialEmail !== undefined ? cleanOfficialEmail : existing.officialEmail,
        supportEmail: cleanSupportEmail !== undefined ? cleanSupportEmail : existing.supportEmail,
        websiteUrl: typeof b.websiteUrl === 'string' ? b.websiteUrl.trim() : existing.websiteUrl,
        businessHours:
          typeof b.businessHours === 'string' ? b.businessHours.trim() : existing.businessHours,
        contactPersonName:
          typeof b.contactPersonName === 'string'
            ? b.contactPersonName.trim()
            : existing.contactPersonName,
        companyDescription:
          typeof b.companyDescription === 'string'
            ? b.companyDescription.trim()
            : existing.companyDescription,
        updatedByUid: req.dbUser!.uid,
        updatedAt: now,
      })
      .where(eq(platformCompanyProfile.id, existing.id))
      .returning();

    await writeAuditLog({
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'COMPANY_PROFILE_UPDATED',
      resourceType: 'platform_company_profile',
      resourceId: String(updated.id),
      ipAddress: req.ip || '',
    });

    res.json({ profile: updated });
  } catch (err) {
    console.error('Admin update company profile error:', err);
    res.status(500).json({ error: 'Failed to save company profile settings' });
  }
});

// Website Enquiries / Contact Requests Management
adminRouter.get('/enquiries', async (req, res) => {
  try {
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
    const reasonFilter = typeof req.query.reason === 'string' ? req.query.reason : 'all';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    let rows = await db.select().from(websiteEnquiries).orderBy(desc(websiteEnquiries.createdAt));
    if (statusFilter !== 'all') rows = rows.filter((r) => r.status === statusFilter);
    if (reasonFilter !== 'all') rows = rows.filter((r) => r.reason === reasonFilter);
    if (search) {
      rows = rows.filter(
        (r) =>
          r.enquiryCode.toLowerCase().includes(search) ||
          r.visitorName.toLowerCase().includes(search) ||
          r.email.toLowerCase().includes(search) ||
          r.mobileNumber.toLowerCase().includes(search) ||
          r.reason.toLowerCase().includes(search) ||
          r.message.toLowerCase().includes(search)
      );
    }

    res.json({ enquiries: rows });
  } catch (err) {
    console.error('Admin list enquiries error:', err);
    res.status(500).json({ error: 'Failed to load website enquiries' });
  }
});

adminRouter.patch('/enquiries/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const { status, internalNotes } = req.body as {
      status?: 'new' | 'in_progress' | 'responded' | 'resolved' | 'closed';
      internalNotes?: string;
    };

    const [existing] = await db.select().from(websiteEnquiries).where(eq(websiteEnquiries.id, id)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Enquiry not found' });

    const validStatuses = ['new', 'in_progress', 'responded', 'resolved', 'closed'];
    const [updated] = await db
      .update(websiteEnquiries)
      .set({
        status: status && validStatuses.includes(status) ? status : existing.status,
        internalNotes: internalNotes !== undefined ? internalNotes.trim() : existing.internalNotes,
        updatedByUid: req.dbUser!.uid,
        updatedAt: new Date(),
      })
      .where(eq(websiteEnquiries.id, id))
      .returning();

    await writeAuditLog({
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'WEBSITE_ENQUIRY_UPDATED',
      resourceType: 'website_enquiry',
      resourceId: existing.enquiryCode,
      metadata: { status: updated.status },
      ipAddress: req.ip || '',
    });

    res.json({ enquiry: updated });
  } catch (err) {
    console.error('Update enquiry error:', err);
    res.status(500).json({ error: 'Failed to update enquiry' });
  }
});

adminRouter.delete('/enquiries/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const deleted = await db.delete(websiteEnquiries).where(eq(websiteEnquiries.id, id)).returning();
    if (deleted.length === 0) return res.status(404).json({ error: 'Enquiry not found' });

    await writeAuditLog({
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'WEBSITE_ENQUIRY_DELETED',
      resourceType: 'website_enquiry',
      resourceId: deleted[0].enquiryCode,
      ipAddress: req.ip || '',
    });

    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete enquiry error:', err);
    res.status(500).json({ error: 'Failed to delete enquiry' });
  }
});

// ============================================================================
// Public Live Demo Verification Governance (Super Admin Only — Isolated Registry)
// ============================================================================

function sanitizeDemoRecord(r: typeof demoVerificationRecords.$inferSelect) {
  return {
    id: r.id,
    recordCode: r.recordCode,
    embeddingDim: r.embeddingDim,
    hasNeuralDescriptor: r.hasNeuralDescriptor,
    templateStored: Boolean(r.encryptedEmbedding && r.iv && r.authTag),
    status: r.status,
    qualityScore: r.qualityScore,
    livenessScore: r.livenessScore,
    livenessPassed: r.livenessPassed,
    challengesCompleted: r.challengesCompleted,
    voiceLanguage: r.voiceLanguage,
    consentAccepted: r.consentAccepted,
    consentVersion: r.consentVersion,
    blockedAttemptCount: r.blockedAttemptCount,
    lastBlockedAt: r.lastBlockedAt,
    ipAddress: r.ipAddress,
    userAgent: r.userAgent,
    verifiedAt: r.verifiedAt,
    deletedAt: r.deletedAt,
    deletedByUid: r.deletedByUid,
    deletedByEmail: r.deletedByEmail,
    deletionReason: r.deletionReason,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function filterDemoRecords(
  rows: Array<typeof demoVerificationRecords.$inferSelect>,
  query: {
    search?: string;
    status?: string;
    dateFrom?: string;
    dateTo?: string;
  }
) {
  let out = rows;
  if (query.status && query.status !== 'all') {
    out = out.filter((r) => r.status === query.status);
  }
  if (query.dateFrom) {
    const from = new Date(query.dateFrom);
    if (!Number.isNaN(from.getTime())) {
      out = out.filter((r) => new Date(r.verifiedAt) >= from);
    }
  }
  if (query.dateTo) {
    const to = new Date(query.dateTo);
    if (!Number.isNaN(to.getTime())) {
      to.setHours(23, 59, 59, 999);
      out = out.filter((r) => new Date(r.verifiedAt) <= to);
    }
  }
  if (query.search) {
    const s = query.search.trim().toLowerCase();
    out = out.filter(
      (r) =>
        r.recordCode.toLowerCase().includes(s) ||
        r.ipAddress.toLowerCase().includes(s) ||
        r.voiceLanguage.toLowerCase().includes(s) ||
        (r.deletionReason || '').toLowerCase().includes(s) ||
        (r.deletedByEmail || '').toLowerCase().includes(s)
    );
  }
  return out;
}

adminRouter.get('/demo-verifications', async (req, res) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
    const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : '';
    const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : '';
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize || 25)));

    const [allRecords, allAttempts, recentDeletions] = await Promise.all([
      db.select().from(demoVerificationRecords).orderBy(desc(demoVerificationRecords.verifiedAt)),
      db.select().from(demoVerificationAttempts).orderBy(desc(demoVerificationAttempts.createdAt)).limit(200),
      db.select().from(demoDeletionLogs).orderBy(desc(demoDeletionLogs.createdAt)).limit(50),
    ]);

    const filtered = filterDemoRecords(allRecords, {
      search,
      status: statusFilter,
      dateFrom,
      dateTo,
    });
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const paged = filtered.slice((page - 1) * pageSize, page * pageSize).map(sanitizeDemoRecord);

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    res.json({
      records: paged,
      pagination: { page, pageSize, total, totalPages },
      summary: {
        totalDemoAttempts: allAttempts.length,
        activeDemoRecords: allRecords.filter((r) => r.status === 'active').length,
        deletedDemoRecords: allRecords.filter((r) => r.status === 'deleted').length,
        blockedRepeatAttempts: allAttempts.filter((a) => a.outcome === 'blocked_already_verified').length,
        todayDemoVerifications: allRecords.filter(
          (r) => r.verifiedAt && new Date(r.verifiedAt) >= todayStart
        ).length,
        failedDemoAttempts: allAttempts.filter(
          (a) =>
            a.outcome === 'rejected_quality' ||
            a.outcome === 'rejected_liveness' ||
            a.outcome === 'rejected_consent' ||
            a.outcome === 'error'
        ).length,
      },
      recentAttempts: allAttempts.slice(0, 50),
      deletionLogs: recentDeletions,
    });
  } catch (err) {
    console.error('Admin list demo verifications error:', err);
    res.status(500).json({ error: 'Failed to load demo verification records' });
  }
});

adminRouter.get('/demo-verifications/export', async (req, res) => {
  try {
    const format = req.query.format === 'json' ? 'json' : 'csv';
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
    const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : '';
    const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : '';

    const allRecords = await db
      .select()
      .from(demoVerificationRecords)
      .orderBy(desc(demoVerificationRecords.verifiedAt));

    const filtered = filterDemoRecords(allRecords, {
      search,
      status: statusFilter,
      dateFrom,
      dateTo,
    }).map((r) => ({
      recordCode: r.recordCode,
      status: r.status,
      verifiedAt: r.verifiedAt ? new Date(r.verifiedAt).toISOString() : '',
      qualityScore: r.qualityScore,
      livenessScore: r.livenessScore,
      livenessPassed: r.livenessPassed,
      hasNeuralDescriptor: r.hasNeuralDescriptor,
      voiceLanguage: r.voiceLanguage,
      blockedAttemptCount: r.blockedAttemptCount,
      lastBlockedAt: r.lastBlockedAt ? new Date(r.lastBlockedAt).toISOString() : '',
      deletedAt: r.deletedAt ? new Date(r.deletedAt).toISOString() : '',
      deletionReason: r.deletionReason || '',
    }));

    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', 'attachment; filename="incorrupt-demo-verifications.json"');
      return res.send(JSON.stringify({ exportedAt: new Date().toISOString(), count: filtered.length, records: filtered }, null, 2));
    }

    const headers = [
      'recordCode',
      'status',
      'verifiedAt',
      'qualityScore',
      'livenessScore',
      'livenessPassed',
      'hasNeuralDescriptor',
      'voiceLanguage',
      'blockedAttemptCount',
      'lastBlockedAt',
      'deletedAt',
      'deletionReason',
    ] as const;

    const escapeCsv = (val: unknown) => {
      const s = String(val ?? '');
      if (/[",\n\r]/.test(s)) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };

    const csvLines = [
      headers.join(','),
      ...filtered.map((row) => headers.map((h) => escapeCsv(row[h])).join(',')),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="incorrupt-demo-verifications.csv"');
    res.send(csvLines.join('\n'));
  } catch (err) {
    console.error('Export demo verifications error:', err);
    res.status(500).json({ error: 'Failed to export demo verification records' });
  }
});

adminRouter.get('/demo-verifications/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid demo verification record ID' });
    }

    const [record] = await db
      .select()
      .from(demoVerificationRecords)
      .where(eq(demoVerificationRecords.id, id))
      .limit(1);
    if (!record) {
      return res.status(404).json({ error: 'Demo verification record not found' });
    }

    const [attempts, deletionLogs] = await Promise.all([
      db
        .select()
        .from(demoVerificationAttempts)
        .where(
          or(
            eq(demoVerificationAttempts.recordId, id),
            eq(demoVerificationAttempts.matchedRecordId, id)
          )
        )
        .orderBy(desc(demoVerificationAttempts.createdAt))
        .limit(100),
      db
        .select()
        .from(demoDeletionLogs)
        .where(eq(demoDeletionLogs.recordId, id))
        .orderBy(desc(demoDeletionLogs.createdAt)),
    ]);

    res.json({
      record: sanitizeDemoRecord(record),
      attempts,
      deletionLogs,
    });
  } catch (err) {
    console.error('Admin demo verification detail error:', err);
    res.status(500).json({ error: 'Failed to load demo verification record detail' });
  }
});

async function executeDemoRecordDeletion(req: AuthRequest, res: any) {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid demo verification record ID' });
    }

    const body = (req.body || {}) as { confirmed?: boolean; reason?: string };
    const cleanReason = typeof body.reason === 'string' ? body.reason.trim() : '';

    if (body.confirmed !== true) {
      return res.status(400).json({
        error: 'Explicit deletion confirmation (confirmed: true) is required.',
      });
    }
    if (cleanReason.length < 5) {
      return res.status(400).json({
        error: 'A deletion reason (minimum 5 characters) is mandatory for compliance auditing.',
      });
    }

    const txOut = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(demoVerificationRecords)
        .where(eq(demoVerificationRecords.id, id))
        .limit(1);

      if (!existing) {
        return { notFound: true as const };
      }
      if (existing.status === 'deleted') {
        return { alreadyDeleted: true as const, record: existing };
      }

      const now = new Date();
      const [updated] = await tx
        .update(demoVerificationRecords)
        .set({
          encryptedEmbedding: null,
          iv: null,
          authTag: null,
          status: 'deleted',
          deletedAt: now,
          deletedByUid: req.dbUser!.uid,
          deletedByEmail: req.dbUser!.email,
          deletionReason: cleanReason,
          updatedAt: now,
        })
        .where(eq(demoVerificationRecords.id, id))
        .returning();

      const [delLog] = await tx
        .insert(demoDeletionLogs)
        .values({
          recordId: existing.id,
          recordCode: existing.recordCode,
          previousStatus: existing.status,
          deletedByUid: req.dbUser!.uid,
          deletedByEmail: req.dbUser!.email,
          reason: cleanReason,
          confirmed: true,
          erasedTemplate: true,
          verifiedAtSnapshot: existing.verifiedAt,
        })
        .returning();

      return {
        notFound: false as const,
        alreadyDeleted: false as const,
        updated,
        delLog,
      };
    });

    if (txOut.notFound) {
      return res.status(404).json({ error: 'Demo verification record not found' });
    }
    if (txOut.alreadyDeleted) {
      return res.status(409).json({
        error: 'This demo verification record has already been deleted and its template erased.',
      });
    }

    await writeAuditLog({
      actorUid: req.dbUser!.uid,
      actorEmail: req.dbUser!.email,
      actorRole: req.dbUser!.role,
      action: 'DEMO_VERIFICATION_RECORD_DELETED',
      resourceType: 'demo_verification_record',
      resourceId: txOut.updated.recordCode,
      metadata: { reason: cleanReason, erasedTemplate: true },
      ipAddress: req.ip || '',
    });

    res.json({
      deleted: true,
      record: sanitizeDemoRecord(txOut.updated),
      deletionLog: txOut.delLog,
      message:
        'Demo verification biometric template erased. This user can now perform live demo verification again.',
    });
  } catch (err) {
    console.error('Admin delete demo verification error:', err);
    res.status(500).json({ error: 'Failed to delete demo verification record' });
  }
}

adminRouter.post('/demo-verifications/:id/delete', executeDemoRecordDeletion);
adminRouter.delete('/demo-verifications/:id', executeDemoRecordDeletion);

