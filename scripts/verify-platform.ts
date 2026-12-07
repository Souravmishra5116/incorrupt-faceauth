import 'dotenv/config';
import http from 'node:http';
import fs from 'node:fs';
import express from 'express';
import JSZip from 'jszip';
import { transformSync } from 'esbuild';
import { eq, and } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import {
  users,
  companies,
  companyMembers,
  plans,
  subscriptions,
  applications,
  applicationPlatforms,
  licenses,
  apiKeys,
  faceTemplates,
  authSessions,
  usageRecords,
  payments,
  paymentMethods,
  auditLogs,
  securityEvents,
  accountStatusHistory,
  companyDeletionHistory,
  subscriptionChangeHistory,
  applicationTransferLogs,
} from '../src/db/schema.ts';
import { sdkRouter } from '../src/server/routes/sdk.ts';
import {
  computeEntitlementFingerprint,
  encryptSensitive,
  generateApiKey,
  generateLicenseKey,
  signOfflineEntitlement,
} from '../src/server/services/crypto.ts';
import { buildSdkPackageZip, type SupportedSdkPlatform } from '../src/server/services/sdkPackager.ts';
import { promotePendingSubscriptionIfDue } from '../src/server/services/subscriptionLifecycle.ts';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function verifyAllSdkPackages() {
  console.log('\n--- 1. Verifying All 5 Generated SDK Packages ---');
  const platforms: SupportedSdkPlatform[] = ['web', 'android', 'ios', 'flutter', 'react-native'];

  for (const plat of platforms) {
    const { filename, buffer } = await buildSdkPackageZip(plat, '2.4.0');
    assert(buffer.length > 500, `${plat} ZIP buffer is too small`);
    const zip = await JSZip.loadAsync(buffer);
    const fileNames = Object.keys(zip.files).filter((f) => !zip.files[f].dir);
    assert(fileNames.length >= 3, `${plat} ZIP expected >= 3 files, got ${fileNames.length}`);

    const contents: Record<string, string> = {};
    for (const fn of fileNames) {
      contents[fn] = await zip.files[fn].async('string');
      assert(contents[fn].trim().length > 20, `${plat}/${fn} is unexpectedly empty`);
    }

    const joined = Object.values(contents).join('\n');

    if (plat === 'web') {
      const pkgKey = fileNames.find((f) => f.endsWith('package.json'))!;
      const pkgJson = JSON.parse(contents[pkgKey]);
      assert(pkgJson.name === '@incorrupt/faceauth-web', 'Invalid web package.json name');
      for (const tsFile of fileNames.filter((f) => f.endsWith('.ts'))) {
        const res = transformSync(contents[tsFile], { loader: 'ts', target: 'es2022' });
        assert(res.code.length > 10, `Web TS transpilation produced empty output in ${tsFile}`);
      }
      assert(joined.includes('X-API-Key') && joined.includes('X-License-Key') && joined.includes('X-App-Identifier'), 'Web SDK missing headers');
      assert(joined.includes('/api/v1/sdk/init') && joined.includes('/api/v1/sdk/license/validate'), 'Web SDK missing endpoints');
    } else if (plat === 'android') {
      assert(joined.includes('X-App-Cert-Fingerprint') && joined.includes('QUEUE_ADD'), 'Android SDK missing cert header or TTS queue');
      assert(joined.includes('/api/v1/sdk/face/verify') && joined.includes('/api/v1/sdk/face/duplicate-check'), 'Android SDK missing endpoints');
    } else if (plat === 'ios') {
      assert(joined.includes('AVSpeechSynthesizer') && joined.includes('X-App-Identifier'), 'iOS SDK missing AVSpeechSynthesizer or identifier header');
      assert(joined.includes('/api/v1/sdk/face/enroll') && joined.includes('/api/v1/sdk/face/verify'), 'iOS SDK missing endpoints');
    } else if (plat === 'flutter') {
      assert(joined.includes('MethodChannel') && joined.includes('incorrupt_faceauth'), 'Flutter SDK missing MethodChannel');
    } else if (plat === 'react-native') {
      const pkgKey = fileNames.find((f) => f.endsWith('package.json'))!;
      const pkgJson = JSON.parse(contents[pkgKey]);
      assert(pkgJson.name === '@incorrupt/react-native-faceauth', 'Invalid RN package.json name');
      for (const tsFile of fileNames.filter((f) => f.endsWith('.ts') || f.endsWith('.tsx'))) {
        const res = transformSync(contents[tsFile], {
          loader: tsFile.endsWith('.tsx') ? 'tsx' : 'ts',
          target: 'es2022',
          jsx: 'automatic',
        });
        assert(res.code.length > 10, `RN TS transpilation produced empty output in ${tsFile}`);
      }
    }
    console.log(`  [PASS] ${filename}: ${fileNames.length} files verified (${buffer.length} bytes)`);
  }
}

async function runIntegrationSuite() {
  const tag = Date.now().toString(36);
  let testUserId: number | null = null;
  let testCompanyId: number | null = null;
  let server: http.Server | null = null;

  try {
    console.log('\n--- 2. Setting up Ephemeral HTTP Server + Isolated Cloud SQL Test Workspace ---');
    const app = express();
    app.use(express.json({ limit: '2mb' }));
    app.use('/api/v1/sdk', sdkRouter);
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const allPlans = await db.select().from(plans);
    const freePlan = allPlans.find((p) => p.billingCycle === 'free') || allPlans[0];
    const paidPlan = allPlans.find((p) => p.billingCycle !== 'free' && p.priceCents > 0) || allPlans[1] || freePlan;
    const [payMethod] = await db.select().from(paymentMethods).limit(1);
    assert(freePlan && paidPlan && payMethod, 'Seeded plans and payment method must exist');

    const [testUser] = await db
      .insert(users)
      .values({
        uid: `test_verify_${tag}`,
        email: `verify-${tag}@incorrupt-test.local`,
        displayName: 'Verify Bot',
        role: 'company_owner',
        emailVerified: true,
        status: 'active',
      })
      .returning();
    testUserId = testUser.id;

    const [comp] = await db
      .insert(companies)
      .values({
        name: `Verify Test Corp ${tag}`,
        clientName: 'Verify Bot',
        registeredApplicationName: 'Verify App A',
        slug: `verify-test-${tag}`,
        country: 'India',
        mobileCountryCode: '+91',
        mobileNumber: '9876543210',
        billingEmail: testUser.email,
        contactEmail: testUser.email,
        status: 'active',
        termsAccepted: true,
        ownerUid: testUser.uid,
        clientCode: `CLT-T${tag}`,
        companyCode: `CMP-T${tag}`,
      })
      .returning();
    testCompanyId = comp.id;

    await db.insert(companyMembers).values({ companyId: comp.id, userId: testUser.id, role: 'owner' });

    const future = new Date(Date.now() + 30 * 86400 * 1000);
    const [paidSub] = await db
      .insert(subscriptions)
      .values({
        companyId: comp.id,
        planId: paidPlan.id,
        status: 'active',
        startsAt: new Date(),
        expiresAt: future,
      })
      .returning();

    const [appA] = await db
      .insert(applications)
      .values({
        companyId: comp.id,
        name: 'Verify App A',
        bundleId: 'app-a.incorrupt-test.local',
        allowedDomains: ['https://app-a.incorrupt-test.local'],
        platforms: ['web', 'android'],
        primaryPlatform: 'web',
        isActiveBinding: true,
        status: 'active',
      })
      .returning();

    await db.insert(applicationPlatforms).values({
      companyId: comp.id,
      appId: appA.id,
      platform: 'web',
      appIdentifier: 'app-a.incorrupt-test.local',
      allowedOrigins: ['https://app-a.incorrupt-test.local'],
      status: 'active',
    });

    const licKey = generateLicenseKey('paid');
    const [lic] = await db
      .insert(licenses)
      .values({
        companyId: comp.id,
        appId: appA.id,
        subscriptionId: paidSub.id,
        licenseKey: licKey,
        tier: 'paid',
        status: 'active',
        allowedPlatforms: ['web', 'android'],
        deviceLimit: paidPlan.deviceLimit,
        apiLimitMonthly: paidPlan.apiLimitMonthly,
        authLimitMonthly: paidPlan.authLimitMonthly,
        enrollmentLimitMonthly: paidPlan.enrollmentLimitMonthly,
        appLimit: 1,
        gpsAccess: true,
        livenessAccess: true,
        duplicateDetectionEnabled: true,
        voiceInstructionsEnabled: true,
        expiresAt: future,
      })
      .returning();

    const prodGen = generateApiKey('production');
    const devGen = generateApiKey('development');
    await db.insert(apiKeys).values([
      {
        companyId: comp.id,
        appId: appA.id,
        name: 'Prod Key',
        environment: 'production',
        keyPrefix: prodGen.keyPrefix,
        keyHash: prodGen.keyHash,
        status: 'active',
      },
      {
        companyId: comp.id,
        appId: appA.id,
        name: 'Dev Key',
        environment: 'development',
        keyPrefix: devGen.keyPrefix,
        keyHash: devGen.keyHash,
        status: 'active',
      },
    ]);

    // Record a payment so we can verify safe delete preserves financial history
    await db.insert(payments).values({
      companyId: comp.id,
      planId: paidPlan.id,
      paymentMethodId: payMethod.id,
      submittedByUserId: testUser.id,
      amountCents: paidPlan.priceCents || 4900,
      currency: 'USD',
      transactionRef: `TXN-VERIFY-${tag}`,
      screenshotData: 'data:image/png;base64,iVBORw0KGgo=',
      status: 'approved',
    });

    // Insert synthetic encrypted biometric template
    const vec = Array.from({ length: 512 }, (_, i) => (i === 0 ? 1 : 0));
    const enc = encryptSensitive(JSON.stringify(vec));
    await db.insert(faceTemplates).values({
      companyId: comp.id,
      appId: appA.id,
      externalUserId: 'emp-verify-01',
      encryptedEmbedding: enc.ciphertext,
      iv: enc.iv,
      authTag: enc.authTag,
      qualityScore: 0.92,
      landmarkCount: 478,
    });

    const callSdk = async (
      endpoint: string,
      opts: { key: string; platform?: string; ident?: string; origin?: string; body?: Record<string, unknown> }
    ) => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-API-Key': opts.key,
        'X-License-Key': licKey,
        'X-SDK-Platform': opts.platform || 'web',
        'X-App-Identifier': opts.ident || 'app-a.incorrupt-test.local',
      };
      if (opts.origin) headers['Origin'] = opts.origin;
      const r = await fetch(`${baseUrl}/api/v1/sdk${endpoint}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(opts.body || {}),
      });
      return { status: r.status, json: (await r.json()) as Record<string, any> };
    };

    console.log('\n--- 3. Testing Wildcard/Domain Security, Platform Licensing & Offline Entitlement ---');
    // 3a. Unauthorized origin must fail
    const badOrigin = await callSdk('/init', {
      key: prodGen.rawKey,
      origin: 'https://evil-phishing.example.com',
      body: { sdkVersion: '2.4.0' },
    });
    assert(badOrigin.status === 403 && badOrigin.json.errorCode === 'DOMAIN_NOT_ALLOWED', 'Expected DOMAIN_NOT_ALLOWED');
    console.log('  [PASS] Unauthorized web Origin blocked (403 DOMAIN_NOT_ALLOWED)');

    // 3b. Unlicensed platform ('ios') must fail
    const badPlat = await callSdk('/init', {
      key: prodGen.rawKey,
      platform: 'ios',
      body: { sdkVersion: '2.4.0' },
    });
    assert(badPlat.status === 403 && badPlat.json.errorCode === 'PLATFORM_NOT_LICENSED', 'Expected PLATFORM_NOT_LICENSED');
    console.log('  [PASS] Unlicensed platform rejected (403 PLATFORM_NOT_LICENSED)');

    // 3c. Authorized paid init mints offline token
    const paidInit = await callSdk('/init', {
      key: prodGen.rawKey,
      origin: 'https://app-a.incorrupt-test.local',
      body: { sdkVersion: '2.4.0' },
    });
    assert(paidInit.status === 200 && typeof paidInit.json.offlineEntitlementToken === 'string', 'Paid init failed');
    const paidOfflineToken = paidInit.json.offlineEntitlementToken as string;

    const validPaidCheck = await callSdk('/license/validate', {
      key: prodGen.rawKey,
      origin: 'https://app-a.incorrupt-test.local',
      body: { offlineEntitlementToken: paidOfflineToken },
    });
    assert(validPaidCheck.status === 200 && validPaidCheck.json.offlineTokenValid === true, 'Paid offline token should validate');
    console.log('  [PASS] Paid init + offline entitlement token validated');

    console.log('\n--- 4. Testing Plan Downgrade -> Production Key Rejection + Stale Offline Token Invalidation ---');
    // Simulate immediate downgrade to Free plan (matching admin.ts transaction)
    const now = new Date();
    await db
      .update(subscriptions)
      .set({ status: 'expired', updatedAt: now })
      .where(and(eq(subscriptions.companyId, comp.id), eq(subscriptions.status, 'active')));
    await db.insert(subscriptions).values({
      companyId: comp.id,
      planId: freePlan.id,
      status: 'active',
      startsAt: now,
      expiresAt: null,
    });
    await db
      .update(licenses)
      .set({
        tier: 'free',
        allowedPlatforms: ['web'],
        apiLimitMonthly: freePlan.apiLimitMonthly,
        authLimitMonthly: freePlan.authLimitMonthly,
        enrollmentLimitMonthly: freePlan.enrollmentLimitMonthly,
        deviceLimit: freePlan.deviceLimit,
        gpsAccess: false,
        offlineEntitlementToken: null,
        offlineExpiresAt: null,
      })
      .where(eq(licenses.id, lic.id));
    await db
      .update(apiKeys)
      .set({ status: 'revoked', revokedAt: now })
      .where(and(eq(apiKeys.companyId, comp.id), eq(apiKeys.environment, 'production')));

    const staleProdCall = await callSdk('/init', {
      key: prodGen.rawKey,
      origin: 'https://app-a.incorrupt-test.local',
    });
    assert(
      staleProdCall.status === 403 &&
        (staleProdCall.json.errorCode === 'API_KEY_REVOKED' ||
          staleProdCall.json.errorCode === 'PRODUCTION_ENTITLEMENT_REQUIRED'),
      `Expected revoked/production rejection, got ${staleProdCall.status} ${staleProdCall.json.errorCode}`
    );
    console.log(`  [PASS] Old production key rejected after downgrade (${staleProdCall.json.errorCode})`);

    const staleOfflineOnDev = await callSdk('/license/validate', {
      key: devGen.rawKey,
      origin: 'https://app-a.incorrupt-test.local',
      body: { offlineEntitlementToken: paidOfflineToken },
    });
    assert(
      staleOfflineOnDev.status === 200 &&
        staleOfflineOnDev.json.offlineTokenValid === false &&
        staleOfflineOnDev.json.offlineTokenReason === 'ENTITLEMENT_CHANGED_OR_REVOKED',
      `Expected stale offline token rejection, got ${JSON.stringify(staleOfflineOnDev.json)}`
    );
    assert(staleOfflineOnDev.json.quotas?.gpsAccess === false, 'Expected refreshed quota gpsAccess=false');
    console.log('  [PASS] Pre-downgrade offline token rejected (ENTITLEMENT_CHANGED_OR_REVOKED) & live quotas refreshed');

    console.log('\n--- 5. Testing Scheduled Next-Renewal Auto-Promotion & Application Binding Transfer ---');
    // 5a. Re-elevate to paid with a fresh prod key, schedule next-renewal downgrade due 1 minute ago, and verify auto-promotion revokes prod key
    const prodGen2 = generateApiKey('production');
    await db.insert(apiKeys).values({
      companyId: comp.id,
      appId: appA.id,
      name: 'Prod Key 2',
      environment: 'production',
      keyPrefix: prodGen2.keyPrefix,
      keyHash: prodGen2.keyHash,
      status: 'active',
    });
    await db
      .update(subscriptions)
      .set({
        planId: paidPlan.id,
        pendingPlanId: freePlan.id,
        pendingChangeEffectiveAt: new Date(Date.now() - 60_000),
        pendingCustomSettings: { reason: 'Scheduled verify downgrade' },
      })
      .where(and(eq(subscriptions.companyId, comp.id), eq(subscriptions.status, 'active')));

    const promoInit = await callSdk('/init', {
      key: prodGen2.rawKey,
      origin: 'https://app-a.incorrupt-test.local',
    });
    assert(
      promoInit.status === 403 &&
        (promoInit.json.errorCode === 'API_KEY_REVOKED' ||
          promoInit.json.errorCode === 'PRODUCTION_ENTITLEMENT_REQUIRED'),
      `Expected auto-promoted free plan to reject Prod Key 2, got ${promoInit.status} ${promoInit.json.errorCode}`
    );
    const [afterPromoSub] = await db
      .select()
      .from(subscriptions)
      .where(and(eq(subscriptions.companyId, comp.id), eq(subscriptions.status, 'active')))
      .limit(1);
    assert(afterPromoSub.planId === freePlan.id && afterPromoSub.pendingPlanId === null, 'Scheduled plan promotion did not clear pendingPlanId');
    console.log('  [PASS] Scheduled next-renewal downgrade auto-promoted on live SDK request & revoked production keys');

    // 5b. Test SDK transfer to App B invalidates App A identifier and old tokens
    const [appB] = await db
      .insert(applications)
      .values({
        companyId: comp.id,
        name: 'Verify App B',
        bundleId: 'app-b.incorrupt-test.local',
        allowedDomains: ['https://app-b.incorrupt-test.local'],
        platforms: ['web'],
        primaryPlatform: 'web',
        isActiveBinding: true,
        status: 'active',
      })
      .returning();
    await db.update(applications).set({ isActiveBinding: false, status: 'transferred' }).where(eq(applications.id, appA.id));
    await db.update(licenses).set({ appId: appB.id, lastTransferredAt: new Date(), transferCount: 1 }).where(eq(licenses.id, lic.id));
    await db.update(apiKeys).set({ appId: appB.id }).where(and(eq(apiKeys.companyId, comp.id), eq(apiKeys.status, 'active')));

    const oldAppRejected = await callSdk('/init', {
      key: devGen.rawKey,
      ident: 'app-a.incorrupt-test.local',
      origin: 'https://app-b.incorrupt-test.local',
    });
    assert(oldAppRejected.status === 403 && oldAppRejected.json.errorCode === 'APPLICATION_ALREADY_BOUND', 'Expected APPLICATION_ALREADY_BOUND for old App A');
    console.log('  [PASS] Old App A rejected immediately after transfer (403 APPLICATION_ALREADY_BOUND)');

    const newAppAccepted = await callSdk('/init', {
      key: devGen.rawKey,
      ident: 'app-b.incorrupt-test.local',
      origin: 'https://app-b.incorrupt-test.local',
    });
    assert(newAppAccepted.status === 200 && newAppAccepted.json.policy?.appName === 'Verify App B', 'Expected App B init to succeed');
    console.log('  [PASS] Newly bound App B authorized cleanly');

    console.log('\n--- 6. Testing Safe Company Delete + Biometric Erasure + Payment Preservation ---');
    const delNow = new Date();
    const deletedTpl = await db.delete(faceTemplates).where(eq(faceTemplates.companyId, comp.id)).returning({ id: faceTemplates.id });
    assert(deletedTpl.length === 1, 'Expected biometric face template to be erased');
    await db.update(apiKeys).set({ status: 'revoked', revokedAt: delNow }).where(eq(apiKeys.companyId, comp.id));
    await db.update(licenses).set({ status: 'revoked', offlineEntitlementToken: null, offlineExpiresAt: null }).where(eq(licenses.companyId, comp.id));
    await db.update(applications).set({ isActiveBinding: false, status: 'disabled', unboundAt: delNow }).where(eq(applications.companyId, comp.id));
    await db.update(companies).set({ status: 'deleted', deletedAt: delNow, deletionReason: 'Integration test delete' }).where(eq(companies.id, comp.id));

    const remainingPay = await db.select().from(payments).where(eq(payments.companyId, comp.id));
    assert(remainingPay.length === 1, 'Financial payment history must be preserved after safe company delete');

    const postDeleteSdk = await callSdk('/init', {
      key: devGen.rawKey,
      ident: 'app-b.incorrupt-test.local',
      origin: 'https://app-b.incorrupt-test.local',
    });
    assert(postDeleteSdk.status === 403 && postDeleteSdk.json.errorCode === 'COMPANY_DELETED', 'Expected 403 COMPANY_DELETED after company deletion');
    console.log('  [PASS] Biometric templates erased, payments preserved, SDK blocked with 403 COMPANY_DELETED');
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    if (testCompanyId) {
      await db.delete(auditLogs).where(eq(auditLogs.companyId, testCompanyId));
      await db.delete(securityEvents).where(eq(securityEvents.companyId, testCompanyId));
      await db.delete(companyDeletionHistory).where(eq(companyDeletionHistory.companyId, testCompanyId));
      await db.delete(accountStatusHistory).where(eq(accountStatusHistory.companyId, testCompanyId));
      await db.delete(subscriptionChangeHistory).where(eq(subscriptionChangeHistory.companyId, testCompanyId));
      await db.delete(applicationTransferLogs).where(eq(applicationTransferLogs.companyId, testCompanyId));
      await db.delete(authSessions).where(eq(authSessions.companyId, testCompanyId));
      await db.delete(usageRecords).where(eq(usageRecords.companyId, testCompanyId));
      await db.delete(faceTemplates).where(eq(faceTemplates.companyId, testCompanyId));
      await db.delete(payments).where(eq(payments.companyId, testCompanyId));
      await db.delete(apiKeys).where(eq(apiKeys.companyId, testCompanyId));
      await db.delete(licenses).where(eq(licenses.companyId, testCompanyId));
      await db.delete(applicationPlatforms).where(eq(applicationPlatforms.companyId, testCompanyId));
      await db.delete(applications).where(eq(applications.companyId, testCompanyId));
      await db.delete(subscriptions).where(eq(subscriptions.companyId, testCompanyId));
      await db.delete(companyMembers).where(eq(companyMembers.companyId, testCompanyId));
      await db.delete(companies).where(eq(companies.id, testCompanyId));
    }
    if (testUserId) {
      await db.delete(users).where(eq(users.id, testUserId));
    }
    console.log('  [CLEANUP] Synthetic verification records removed from Cloud SQL');
  }
}

async function main() {
  await verifyAllSdkPackages();
  await runIntegrationSuite();
  console.log('\nALL PLATFORM & SDK PACKAGE VERIFICATIONS PASSED.\n');
  process.exit(0);
}

main().catch((err) => {
  console.error('\nVERIFICATION FAILED:', err);
  process.exit(1);
});
