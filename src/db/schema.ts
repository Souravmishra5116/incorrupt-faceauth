import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  timestamp,
  doublePrecision,
  jsonb,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').default('').notNull(),
  role: text('role').default('company_owner').notNull(), // 'super_admin' | 'company_owner' | 'developer'
  emailVerified: boolean('email_verified').default(false).notNull(),
  totpSecretEnc: text('totp_secret_enc'),
  totpIv: text('totp_iv'),
  totpTag: text('totp_tag'),
  totpEnabled: boolean('totp_enabled').default(false).notNull(),
  status: text('status').default('active').notNull(), // 'active' | 'suspended' | 'blocked' | 'pending' | 'deleted'
  mobileCountryCode: text('mobile_country_code').default('').notNull(),
  mobileNumber: text('mobile_number').default('').notNull(),
  country: text('country').default('').notNull(),
  lastLoginAt: timestamp('last_login_at'),
  lastActivityAt: timestamp('last_activity_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  description: text('description').notNull(),
});

export const permissions = pgTable('permissions', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  description: text('description').notNull(),
});

export const rolePermissions = pgTable(
  'role_permissions',
  {
    id: serial('id').primaryKey(),
    roleId: integer('role_id')
      .references(() => roles.id, { onDelete: 'cascade' })
      .notNull(),
    permissionId: integer('permission_id')
      .references(() => permissions.id, { onDelete: 'cascade' })
      .notNull(),
  },
  (table) => [uniqueIndex('role_perm_unique_idx').on(table.roleId, table.permissionId)]
);

export const companies = pgTable('companies', {
  id: serial('id').primaryKey(),
  clientCode: text('client_code').default('').notNull(),
  companyCode: text('company_code').default('').notNull(),
  name: text('name').notNull(),
  clientName: text('client_name').default('').notNull(),
  registeredApplicationName: text('registered_application_name').default('').notNull(),
  slug: text('slug').notNull().unique(),
  website: text('website').default('').notNull(),
  country: text('country').default('Global').notNull(),
  mobileCountryCode: text('mobile_country_code').default('').notNull(),
  mobileNumber: text('mobile_number').default('').notNull(),
  gstNumber: text('gst_number').default('').notNull(),
  billingEmail: text('billing_email').notNull(),
  contactEmail: text('contact_email').default('').notNull(),
  status: text('status').default('active').notNull(), // 'active' | 'suspended' | 'blocked' | 'pending' | 'deleted'
  statusReason: text('status_reason').default('').notNull(),
  statusChangedByUid: text('status_changed_by_uid').default('').notNull(),
  statusChangedAt: timestamp('status_changed_at'),
  deletedAt: timestamp('deleted_at'),
  deletedByUid: text('deleted_by_uid').default('').notNull(),
  deletionReason: text('deletion_reason').default('').notNull(),
  termsAccepted: boolean('terms_accepted').default(false).notNull(),
  termsAcceptedAt: timestamp('terms_accepted_at'),
  termsVersion: text('terms_version').default('v1.0').notNull(),
  retentionDays: integer('retention_days').default(90).notNull(),
  ownerUid: text('owner_uid').notNull(),
  lastActivityAt: timestamp('last_activity_at').defaultNow(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const companyMembers = pgTable(
  'company_members',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').default('owner').notNull(), // 'owner' | 'admin' | 'developer'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('company_user_unique_idx').on(table.companyId, table.userId)]
);

export const plans = pgTable('plans', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  planCode: text('plan_code').default('').notNull(),
  planCategory: text('plan_category').default('commercial').notNull(), // 'sandbox' | 'starter' | 'growth' | 'enterprise' | 'custom' | 'commercial'
  slug: text('slug').notNull().unique(),
  description: text('description').notNull(),
  billingCycle: text('billing_cycle').notNull(), // 'free' | 'monthly' | 'quarterly' | 'half_yearly' | 'yearly' | 'lifetime' | 'enterprise'
  priceCents: integer('price_cents').default(0).notNull(),
  currency: text('currency').default('USD').notNull(),
  apiLimitMonthly: integer('api_limit_monthly').default(10000).notNull(),
  authLimitMonthly: integer('auth_limit_monthly').default(2500).notNull(),
  deviceLimit: integer('device_limit').default(50).notNull(),
  appLimit: integer('app_limit').default(1).notNull(),
  allowedPlatforms: jsonb('allowed_platforms').$type<string[]>().default(['web', 'android', 'ios', 'flutter', 'react-native']).notNull(),
  gpsEnabled: boolean('gps_enabled').default(true).notNull(),
  livenessEnabled: boolean('liveness_enabled').default(true).notNull(),
  duplicateDetectionEnabled: boolean('duplicate_detection_enabled').default(true).notNull(),
  voiceInstructionsEnabled: boolean('voice_instructions_enabled').default(true).notNull(),
  enrollmentLimitMonthly: integer('enrollment_limit_monthly').default(1000).notNull(),
  transferLimit: integer('transfer_limit').default(5).notNull(),
  supportLevel: text('support_level').default('standard').notNull(),
  otherPermissions: jsonb('other_permissions').$type<Record<string, unknown>>().default({}).notNull(),
  status: text('status').default('active').notNull(), // 'active' | 'inactive' | 'archived'
  isActive: boolean('is_active').default(true).notNull(),
  archivedAt: timestamp('archived_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    planId: integer('plan_id')
      .references(() => plans.id)
      .notNull(),
    status: text('status').default('active').notNull(), // 'active' | 'pending' | 'expired' | 'cancelled'
    customPriceCents: integer('custom_price_cents'),
    pendingPlanId: integer('pending_plan_id'),
    pendingChangeEffectiveAt: timestamp('pending_change_effective_at'),
    pendingCustomSettings: jsonb('pending_custom_settings').$type<Record<string, unknown>>(),
    adminNotes: text('admin_notes').default('').notNull(),
    assignedByUid: text('assigned_by_uid').default('').notNull(),
    startsAt: timestamp('starts_at').defaultNow().notNull(),
    expiresAt: timestamp('expires_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('sub_company_idx').on(table.companyId)]
);

export const paymentMethods = pgTable('payment_methods', {
  id: serial('id').primaryKey(),
  type: text('type').notNull(), // 'upi' | 'binance_pay' | 'usdt_trc20'
  label: text('label').notNull(),
  accountIdentifier: text('account_identifier').notNull(),
  qrImageUrl: text('qr_image_url').default('').notNull(),
  instructions: text('instructions').notNull(),
  currency: text('currency').default('USD').notNull(),
  minAmountCents: integer('min_amount_cents').default(100).notNull(),
  enabled: boolean('enabled').default(true).notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    planId: integer('plan_id')
      .references(() => plans.id)
      .notNull(),
    paymentMethodId: integer('payment_method_id')
      .references(() => paymentMethods.id)
      .notNull(),
    submittedByUserId: integer('submitted_by_user_id')
      .references(() => users.id)
      .notNull(),
    amountCents: integer('amount_cents').notNull(),
    currency: text('currency').default('USD').notNull(),
    transactionRef: text('transaction_ref').notNull().unique(),
    screenshotData: text('screenshot_data').notNull(),
    status: text('status').default('pending').notNull(), // 'pending' | 'approved' | 'rejected' | 'refunded'
    adminNotes: text('admin_notes').default('').notNull(),
    rejectionReason: text('rejection_reason').default('').notNull(),
    refundStatus: text('refund_status').default('none').notNull(), // 'none' | 'requested' | 'refunded'
    reviewedByUid: text('reviewed_by_uid'),
    reviewedAt: timestamp('reviewed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('payments_company_idx').on(table.companyId), index('payments_status_idx').on(table.status)]
);

export const applications = pgTable(
  'applications',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    description: text('description').default('').notNull(),
    bundleId: text('bundle_id').default('').notNull(),
    allowedDomains: jsonb('allowed_domains').$type<string[]>().default([]).notNull(),
    platforms: jsonb('platforms').$type<string[]>().default(['web', 'android', 'ios']).notNull(),
    gpsEnabled: boolean('gps_enabled').default(true).notNull(),
    gpsRequired: boolean('gps_required').default(false).notNull(),
    geofenceLat: doublePrecision('geofence_lat'),
    geofenceLng: doublePrecision('geofence_lng'),
    geofenceRadiusM: integer('geofence_radius_m').default(500).notNull(),
    gpsAccuracyThresholdM: integer('gps_accuracy_threshold_m').default(300).notNull(),
    livenessMode: text('liveness_mode').default('layered').notNull(), // 'passive' | 'active' | 'layered'
    requiredChallenges: jsonb('required_challenges').$type<string[]>().default(['look_straight', 'turn_left', 'turn_right', 'blink', 'return_center']).notNull(),
    voiceLanguage: text('voice_language').default('en').notNull(), // 'en' | 'hi' | 'hinglish'
    matchThreshold: doublePrecision('match_threshold').default(0.78).notNull(),
    duplicateThreshold: doublePrecision('duplicate_threshold').default(0.88).notNull(),
    duplicateDetectionEnabled: boolean('duplicate_detection_enabled').default(true).notNull(),
    primaryPlatform: text('primary_platform').default('web').notNull(),
    isActiveBinding: boolean('is_active_binding').default(true).notNull(),
    boundAt: timestamp('bound_at').defaultNow().notNull(),
    unboundAt: timestamp('unbound_at'),
    status: text('status').default('active').notNull(), // 'active' | 'disabled' | 'transferred'
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('apps_company_idx').on(table.companyId)]
);

export const licenses = pgTable(
  'licenses',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    appId: integer('app_id')
      .references(() => applications.id, { onDelete: 'cascade' })
      .notNull(),
    subscriptionId: integer('subscription_id').references(() => subscriptions.id),
    licenseKey: text('license_key').notNull().unique(),
    tier: text('tier').default('free').notNull(), // 'free' | 'paid' | 'enterprise'
    status: text('status').default('active').notNull(), // 'active' | 'pending' | 'suspended' | 'revoked' | 'expired' | 'cancelled'
    allowedPlatforms: jsonb('allowed_platforms').$type<string[]>().default(['web', 'android', 'ios', 'flutter', 'react-native']).notNull(),
    deviceLimit: integer('device_limit').default(50).notNull(),
    apiLimitMonthly: integer('api_limit_monthly').default(10000).notNull(),
    authLimitMonthly: integer('auth_limit_monthly').default(2500).notNull(),
    enrollmentLimitMonthly: integer('enrollment_limit_monthly').default(1000).notNull(),
    appLimit: integer('app_limit').default(1).notNull(),
    gpsAccess: boolean('gps_access').default(true).notNull(),
    livenessAccess: boolean('liveness_access').default(true).notNull(),
    duplicateDetectionEnabled: boolean('duplicate_detection_enabled').default(true).notNull(),
    voiceInstructionsEnabled: boolean('voice_instructions_enabled').default(true).notNull(),
    customPermissions: jsonb('custom_permissions').$type<Record<string, unknown>>().default({}).notNull(),
    transferCount: integer('transfer_count').default(0).notNull(),
    maxTransferCount: integer('max_transfer_count').default(5).notNull(),
    lastTransferredAt: timestamp('last_transferred_at'),
    lastUsedAt: timestamp('last_used_at'),
    startsAt: timestamp('starts_at').defaultNow().notNull(),
    expiresAt: timestamp('expires_at'),
    offlineEntitlementToken: text('offline_entitlement_token'),
    offlineExpiresAt: timestamp('offline_expires_at'),
    revokedReason: text('revoked_reason').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('licenses_company_idx').on(table.companyId)]
);

export const apiKeys = pgTable(
  'api_keys',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    appId: integer('app_id')
      .references(() => applications.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    environment: text('environment').default('development').notNull(), // 'development' | 'production'
    keyPrefix: text('key_prefix').notNull(),
    keyHash: text('key_hash').notNull().unique(),
    status: text('status').default('active').notNull(), // 'active' | 'revoked'
    lastUsedAt: timestamp('last_used_at'),
    expiresAt: timestamp('expires_at'),
    revokedAt: timestamp('revoked_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('apikeys_company_idx').on(table.companyId)]
);

export const devices = pgTable(
  'devices',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    appId: integer('app_id')
      .references(() => applications.id, { onDelete: 'cascade' })
      .notNull(),
    deviceFingerprint: text('device_fingerprint').notNull(),
    deviceName: text('device_name').default('Unknown Device').notNull(),
    platform: text('platform').notNull(),
    osVersion: text('os_version').default('').notNull(),
    appVersion: text('app_version').default('').notNull(),
    isBlocked: boolean('is_blocked').default(false).notNull(),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('device_app_fp_idx').on(table.appId, table.deviceFingerprint),
    index('devices_company_idx').on(table.companyId),
  ]
);

export const faceTemplates = pgTable(
  'face_templates',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    appId: integer('app_id')
      .references(() => applications.id, { onDelete: 'cascade' })
      .notNull(),
    externalUserId: text('external_user_id').notNull(),
    encryptedEmbedding: text('encrypted_embedding').notNull(),
    iv: text('iv').notNull(),
    authTag: text('auth_tag').notNull(),
    qualityScore: doublePrecision('quality_score').notNull(),
    landmarkCount: integer('landmark_count').default(478).notNull(),
    consentGrantedAt: timestamp('consent_granted_at').defaultNow().notNull(),
    consentVersion: text('consent_version').default('v1.0').notNull(),
    expiresAt: timestamp('expires_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('face_app_ext_user_idx').on(table.appId, table.externalUserId),
    index('face_company_idx').on(table.companyId),
  ]
);

export const authSessions = pgTable(
  'auth_sessions',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    appId: integer('app_id')
      .references(() => applications.id, { onDelete: 'cascade' })
      .notNull(),
    externalUserId: text('external_user_id').notNull(),
    deviceId: integer('device_id').references(() => devices.id, { onDelete: 'set null' }),
    sessionType: text('session_type').notNull(), // 'enroll' | 'login' | 'verify'
    platform: text('platform').notNull(),
    similarityScore: doublePrecision('similarity_score'),
    livenessPassed: boolean('liveness_passed').default(false).notNull(),
    livenessChallenges: jsonb('liveness_challenges').$type<string[]>().default([]).notNull(),
    spoofRiskScore: doublePrecision('spoof_risk_score').default(0).notNull(),
    qualityScore: doublePrecision('quality_score').default(0).notNull(),
    gpsLat: doublePrecision('gps_lat'),
    gpsLng: doublePrecision('gps_lng'),
    gpsAccuracyM: doublePrecision('gps_accuracy_m'),
    gpsMockRisk: boolean('gps_mock_risk').default(false).notNull(),
    gpsPassed: boolean('gps_passed').default(true).notNull(),
    gpsStatus: text('gps_status').default('captured').notNull(),
    status: text('status').notNull(), // 'passed' | 'failed' | 'blocked'
    errorCode: text('error_code').default('').notNull(),
    failureReason: text('failure_reason').default('').notNull(),
    requestId: text('request_id').default('').notNull(),
    durationMs: integer('duration_ms').default(0).notNull(),
    sdkVersion: text('sdk_version').default('2.4.0').notNull(),
    ipAddress: text('ip_address').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('sessions_company_idx').on(table.companyId), index('sessions_app_idx').on(table.appId)]
);

export const usageRecords = pgTable(
  'usage_records',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    appId: integer('app_id')
      .references(() => applications.id, { onDelete: 'cascade' })
      .notNull(),
    periodKey: text('period_key').notNull(), // YYYY-MM
    apiCalls: integer('api_calls').default(0).notNull(),
    authSuccessCount: integer('auth_success_count').default(0).notNull(),
    authFailCount: integer('auth_fail_count').default(0).notNull(),
    enrollCount: integer('enroll_count').default(0).notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('usage_app_period_idx').on(table.appId, table.periodKey)]
);

export const sdkVersions = pgTable('sdk_versions', {
  id: serial('id').primaryKey(),
  platform: text('platform').notNull(), // 'android' | 'ios' | 'flutter' | 'react-native' | 'web'
  version: text('version').notNull(),
  minCompatibleVersion: text('min_compatible_version').notNull(),
  changelog: text('changelog').notNull(),
  checksumSha256: text('checksum_sha256').notNull(),
  isLatest: boolean('is_latest').default(true).notNull(),
  releasedAt: timestamp('released_at').defaultNow().notNull(),
});

export const documentation = pgTable('documentation', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  category: text('category').notNull(),
  sdkPlatform: text('sdk_platform').default('all').notNull(),
  sdkVersion: text('sdk_version').default('2.4.0').notNull(),
  summary: text('summary').default('').notNull(),
  contentMarkdown: text('content_markdown').notNull(),
  codeExample: text('code_example').default('').notNull(),
  pdfGuideUrl: text('pdf_guide_url').default('').notNull(),
  sortOrder: integer('sort_order').default(10).notNull(),
  published: boolean('published').default(true).notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const supportTickets = pgTable(
  'support_tickets',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    createdByUid: text('created_by_uid').notNull(),
    subject: text('subject').notNull(),
    category: text('category').default('technical').notNull(),
    priority: text('priority').default('medium').notNull(), // 'low' | 'medium' | 'high' | 'critical'
    status: text('status').default('open').notNull(), // 'open' | 'in_progress' | 'resolved' | 'closed'
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('tickets_company_idx').on(table.companyId)]
);

export const ticketMessages = pgTable('ticket_messages', {
  id: serial('id').primaryKey(),
  ticketId: integer('ticket_id')
    .references(() => supportTickets.id, { onDelete: 'cascade' })
    .notNull(),
  senderUid: text('sender_uid').notNull(),
  senderRole: text('sender_role').notNull(),
  message: text('message').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id').references(() => companies.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    message: text('message').notNull(),
    type: text('type').default('info').notNull(), // 'info' | 'success' | 'warning' | 'alert'
    isRead: boolean('is_read').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notif_company_idx').on(table.companyId)]
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id').references(() => companies.id, { onDelete: 'set null' }),
    actorUid: text('actor_uid').notNull(),
    actorEmail: text('actor_email').default('').notNull(),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id').default('').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}).notNull(),
    ipAddress: text('ip_address').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('audit_company_idx').on(table.companyId)]
);

// Relations
export const companiesRelations = relations(companies, ({ many }) => ({
  members: many(companyMembers),
  applications: many(applications),
  subscriptions: many(subscriptions),
  payments: many(payments),
  licenses: many(licenses),
  apiKeys: many(apiKeys),
}));

export const applicationsRelations = relations(applications, ({ one, many }) => ({
  company: one(companies, { fields: [applications.companyId], references: [companies.id] }),
  licenses: many(licenses),
  apiKeys: many(apiKeys),
  devices: many(devices),
  faceTemplates: many(faceTemplates),
}));

export const subscriptionsRelations = relations(subscriptions, ({ one }) => ({
  company: one(companies, { fields: [subscriptions.companyId], references: [companies.id] }),
  plan: one(plans, { fields: [subscriptions.planId], references: [plans.id] }),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  company: one(companies, { fields: [payments.companyId], references: [companies.id] }),
  plan: one(plans, { fields: [payments.planId], references: [plans.id] }),
  paymentMethod: one(paymentMethods, { fields: [payments.paymentMethodId], references: [paymentMethods.id] }),
}));

// Isolated Testing Lab Tables (never mixed with production biometric/company tables)
export const testUsers = pgTable(
  'test_users',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    createdByUid: text('created_by_uid').notNull(),
    externalUserId: text('external_user_id').notNull(),
    fullName: text('full_name').notNull(),
    email: text('email').default('').notNull(),
    department: text('department').default('QA Lab').notNull(),
    notes: text('notes').default('').notNull(),
    status: text('status').default('active').notNull(), // 'active' | 'disabled'
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('test_user_company_ext_idx').on(table.companyId, table.externalUserId),
    index('test_users_company_idx').on(table.companyId),
  ]
);

export const testFaceTemplates = pgTable(
  'test_face_templates',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    testUserId: integer('test_user_id')
      .references(() => testUsers.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    encryptedEmbedding: text('encrypted_embedding').notNull(),
    iv: text('iv').notNull(),
    authTag: text('auth_tag').notNull(),
    embeddingDim: integer('embedding_dim').default(256).notNull(),
    qualityScore: doublePrecision('quality_score').notNull(),
    consentGrantedAt: timestamp('consent_granted_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('test_templates_company_idx').on(table.companyId)]
);

export const testSessions = pgTable(
  'test_sessions',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    testUserId: integer('test_user_id').references(() => testUsers.id, { onDelete: 'set null' }),
    externalUserId: text('external_user_id').notNull(),
    mode: text('mode').default('backend').notNull(), // 'local' | 'backend'
    sessionType: text('session_type').notNull(), // 'enroll' | 'verify' | 'login' | 'liveness' | 'gps' | 'spoof'
    similarityScore: doublePrecision('similarity_score'),
    livenessPassed: boolean('liveness_passed').default(false).notNull(),
    challengesCompleted: jsonb('challenges_completed').$type<string[]>().default([]).notNull(),
    spoofRiskScore: doublePrecision('spoof_risk_score').default(0).notNull(),
    qualityScore: doublePrecision('quality_score').default(0).notNull(),
    gpsLat: doublePrecision('gps_lat'),
    gpsLng: doublePrecision('gps_lng'),
    gpsAccuracyM: doublePrecision('gps_accuracy_m'),
    gpsDistanceM: doublePrecision('gps_distance_m'),
    gpsPassed: boolean('gps_passed').default(true).notNull(),
    voiceLanguage: text('voice_language').default('en').notNull(),
    durationMs: integer('duration_ms').default(0).notNull(),
    status: text('status').notNull(), // 'passed' | 'failed' | 'blocked'
    errorCode: text('error_code').default('').notNull(),
    details: jsonb('details').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('test_sessions_company_idx').on(table.companyId)]
);

export const testPerformanceRecords = pgTable(
  'test_performance_records',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    mode: text('mode').default('backend').notNull(),
    detectionMs: doublePrecision('detection_ms').default(0).notNull(),
    embeddingMs: doublePrecision('embedding_ms').default(0).notNull(),
    matchingMs: doublePrecision('matching_ms').default(0).notNull(),
    totalDurationMs: doublePrecision('total_duration_ms').default(0).notNull(),
    fps: doublePrecision('fps').default(0).notNull(),
    cameraResolution: text('camera_resolution').default('640x480').notNull(),
    platform: text('platform').default('web').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('test_perf_company_idx').on(table.companyId)]
);

export const platformSettings = pgTable('platform_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  value: jsonb('value').$type<Record<string, unknown>>().default({}).notNull(),
  updatedByUid: text('updated_by_uid').default('').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Multi-platform identities registered under a single logical bound application
export const applicationPlatforms = pgTable(
  'application_platforms',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    appId: integer('app_id')
      .references(() => applications.id, { onDelete: 'cascade' })
      .notNull(),
    platform: text('platform').notNull(), // 'web' | 'android' | 'ios' | 'flutter' | 'react-native'
    appIdentifier: text('app_identifier').notNull(), // domain | packageName | bundleId
    certFingerprint: text('cert_fingerprint').default('').notNull(), // Android SHA-256 signing cert
    allowedOrigins: jsonb('allowed_origins').$type<string[]>().default([]).notNull(),
    status: text('status').default('active').notNull(), // 'active' | 'disabled'
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('app_platform_ident_idx').on(table.appId, table.platform, table.appIdentifier),
    index('app_platforms_company_idx').on(table.companyId),
  ]
);

// Atomic SDK transfer history (Application A -> Application B)
export const applicationTransferLogs = pgTable(
  'application_transfer_logs',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    licenseId: integer('license_id')
      .references(() => licenses.id, { onDelete: 'cascade' })
      .notNull(),
    oldAppId: integer('old_app_id')
      .references(() => applications.id, { onDelete: 'cascade' })
      .notNull(),
    newAppId: integer('new_app_id')
      .references(() => applications.id, { onDelete: 'cascade' })
      .notNull(),
    oldAppName: text('old_app_name').notNull(),
    newAppName: text('new_app_name').notNull(),
    oldPlatform: text('old_platform').default('web').notNull(),
    newPlatform: text('new_platform').default('web').notNull(),
    oldIdentifier: text('old_identifier').default('').notNull(),
    newIdentifier: text('new_identifier').default('').notNull(),
    initiatedByUid: text('initiated_by_uid').notNull(),
    initiatedByEmail: text('initiated_by_email').default('').notNull(),
    reason: text('reason').default('').notNull(),
    status: text('status').default('completed').notNull(), // 'pending_approval' | 'completed' | 'rejected' | 'rolled_back'
    approvedByUid: text('approved_by_uid'),
    rejectionReason: text('rejection_reason').default('').notNull(),
    suspiciousFlag: boolean('suspicious_flag').default(false).notNull(),
    ipAddress: text('ip_address').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    completedAt: timestamp('completed_at'),
  },
  (table) => [
    index('transfer_logs_company_idx').on(table.companyId),
    index('transfer_logs_license_idx').on(table.licenseId),
  ]
);

// 1:N Duplicate face detection audit & alert records
export const duplicateDetectionEvents = pgTable(
  'duplicate_detection_events',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    appId: integer('app_id')
      .references(() => applications.id, { onDelete: 'cascade' })
      .notNull(),
    attemptedExternalUserId: text('attempted_external_user_id').notNull(),
    matchedCompanyId: integer('matched_company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    matchedAppId: integer('matched_app_id')
      .references(() => applications.id, { onDelete: 'cascade' })
      .notNull(),
    matchedExternalUserId: text('matched_external_user_id').notNull(),
    scope: text('scope').notNull(), // 'same_client' | 'cross_client'
    similarityScore: doublePrecision('similarity_score').notNull(),
    thresholdUsed: doublePrecision('threshold_used').notNull(),
    actionTaken: text('action_taken').default('blocked').notNull(), // 'blocked' | 'flagged'
    reviewStatus: text('review_status').default('open').notNull(), // 'open' | 'reviewed' | 'resolved'
    reviewerNotes: text('reviewer_notes').default('').notNull(),
    requestId: text('request_id').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('dup_events_company_idx').on(table.companyId),
    index('dup_events_scope_idx').on(table.scope),
  ]
);

// Verification & Biometric Deletion Request System
export const verificationDeletionRequests = pgTable(
  'verification_deletion_requests',
  {
    id: serial('id').primaryKey(),
    requestCode: text('request_code').notNull().unique(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    appId: integer('app_id')
      .references(() => applications.id, { onDelete: 'cascade' })
      .notNull(),
    sessionId: integer('session_id').references(() => authSessions.id, { onDelete: 'set null' }),
    faceTemplateId: integer('face_template_id'),
    externalUserId: text('external_user_id').notNull(),
    requesterUid: text('requester_uid').notNull(),
    requesterEmail: text('requester_email').default('').notNull(),
    reasonCode: text('reason_code').notNull(), // 'incorrect_verification' | 'duplicate_record' | 'wrong_user_id' | 'test_development' | 'user_requested' | 'privacy_removal' | 'other'
    explanation: text('explanation').default('').notNull(),
    status: text('status').default('pending').notNull(), // 'pending' | 'under_review' | 'approved' | 'rejected' | 'completed'
    adminResponse: text('admin_response').default('').notNull(),
    rejectionReason: text('rejection_reason').default('').notNull(),
    reviewedByUid: text('reviewed_by_uid'),
    reviewedAt: timestamp('reviewed_at'),
    completedAt: timestamp('completed_at'),
    deletionScope: jsonb('deletion_scope').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('del_req_company_idx').on(table.companyId),
    index('del_req_status_idx').on(table.status),
  ]
);

export const deletionAuditLogs = pgTable(
  'deletion_audit_logs',
  {
    id: serial('id').primaryKey(),
    deletionRequestId: integer('deletion_request_id')
      .references(() => verificationDeletionRequests.id, { onDelete: 'cascade' })
      .notNull(),
    companyId: integer('company_id').notNull(),
    actorUid: text('actor_uid').notNull(),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    details: jsonb('details').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('del_audit_req_idx').on(table.deletionRequestId)]
);

export const securityEvents = pgTable(
  'security_events',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id').references(() => companies.id, { onDelete: 'set null' }),
    actorUid: text('actor_uid').default('').notNull(),
    actorEmail: text('actor_email').default('').notNull(),
    eventType: text('event_type').notNull(),
    severity: text('severity').default('medium').notNull(), // 'low' | 'medium' | 'high' | 'critical'
    description: text('description').notNull(),
    requestId: text('request_id').default('').notNull(),
    ipAddress: text('ip_address').default('').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}).notNull(),
    resolved: boolean('resolved').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('sec_events_company_idx').on(table.companyId),
    index('sec_events_severity_idx').on(table.severity),
  ]
);

// Official Platform Owner Company Profile & Public Contact Settings (INCORRUPT PRIVATE LIMITED)
export const platformCompanyProfile = pgTable('platform_company_profile', {
  id: serial('id').primaryKey(),
  companyName: text('company_name').default('INCORRUPT PRIVATE LIMITED').notNull(),
  companyLogoUrl: text('company_logo_url').default('').notNull(),
  gstNumber: text('gst_number').default('').notNull(),
  cinNumber: text('cin_number').default('').notNull(),
  registeredOfficeAddress: text('registered_office_address').default('').notNull(),
  businessContactNumber: text('business_contact_number').default('').notNull(),
  whatsappNumber: text('whatsapp_number').default('').notNull(),
  defaultWhatsappMessage: text('default_whatsapp_message')
    .default('Hello INCORRUPT PRIVATE LIMITED, I visited your website and would like to know more about your FaceAuth SDK.')
    .notNull(),
  officialEmail: text('official_email').default('').notNull(),
  supportEmail: text('support_email').default('').notNull(),
  websiteUrl: text('website_url').default('').notNull(),
  businessHours: text('business_hours').default('Mon – Sat · 09:30 AM – 06:30 PM IST').notNull(),
  contactPersonName: text('contact_person_name').default('').notNull(),
  companyDescription: text('company_description').default('').notNull(),
  updatedByUid: text('updated_by_uid').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Public Website Contact Enquiries / WhatsApp Pre-Enquiry Requests
export const websiteEnquiries = pgTable(
  'website_enquiries',
  {
    id: serial('id').primaryKey(),
    enquiryCode: text('enquiry_code').notNull().unique(),
    visitorName: text('visitor_name').default('').notNull(),
    email: text('email').default('').notNull(),
    mobileNumber: text('mobile_number').default('').notNull(),
    reason: text('reason').notNull(),
    message: text('message').default('').notNull(),
    sourceChannel: text('source_channel').default('contact_form').notNull(), // 'contact_form' | 'whatsapp_intent'
    status: text('status').default('new').notNull(), // 'new' | 'in_progress' | 'responded' | 'resolved' | 'closed'
    internalNotes: text('internal_notes').default('').notNull(),
    updatedByUid: text('updated_by_uid').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('web_enq_status_idx').on(table.status), index('web_enq_reason_idx').on(table.reason)]
);

// Detailed field-level audit history for Owner edits to client/company registration fields
export const clientProfileUpdateLogs = pgTable(
  'client_profile_update_logs',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    fieldName: text('field_name').notNull(),
    previousValue: text('previous_value').default('').notNull(),
    newValue: text('new_value').default('').notNull(),
    adminUid: text('admin_uid').notNull(),
    adminEmail: text('admin_email').default('').notNull(),
    changeReason: text('change_reason').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('client_upd_company_idx').on(table.companyId)]
);

// Account status transitions (Active / Suspended / Blocked / Pending / Deleted)
export const accountStatusHistory = pgTable(
  'account_status_history',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    previousStatus: text('previous_status').notNull(),
    newStatus: text('new_status').notNull(),
    reason: text('reason').default('').notNull(),
    actorUid: text('actor_uid').notNull(),
    actorEmail: text('actor_email').default('').notNull(),
    actorRole: text('actor_role').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('acct_status_company_idx').on(table.companyId)]
);

// Immutable deletion history log preserving financial/compliance trace
export const companyDeletionHistory = pgTable(
  'company_deletion_history',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id').notNull(),
    companyName: text('company_name').notNull(),
    clientName: text('client_name').default('').notNull(),
    clientCode: text('client_code').default('').notNull(),
    companyCode: text('company_code').default('').notNull(),
    actorUid: text('actor_uid').notNull(),
    actorEmail: text('actor_email').default('').notNull(),
    reason: text('reason').notNull(),
    snapshotSummary: jsonb('snapshot_summary').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('comp_del_hist_company_idx').on(table.companyId)]
);

// Client Subscription Change History (Upgrade / Downgrade / Change / Extend / Custom Assign)
export const subscriptionChangeHistory = pgTable(
  'subscription_change_history',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    subscriptionId: integer('subscription_id').references(() => subscriptions.id, { onDelete: 'set null' }),
    previousPlanId: integer('previous_plan_id'),
    previousPlanName: text('previous_plan_name').default('').notNull(),
    newPlanId: integer('new_plan_id').notNull(),
    newPlanName: text('new_plan_name').notNull(),
    actionType: text('action_type').notNull(), // 'upgrade' | 'downgrade' | 'change' | 'extend' | 'custom_assign' | 'initial'
    applyTiming: text('apply_timing').default('immediate').notNull(), // 'immediate' | 'next_renewal'
    customPriceCents: integer('custom_price_cents'),
    previousSnapshot: jsonb('previous_snapshot').$type<Record<string, unknown>>().default({}).notNull(),
    newSnapshot: jsonb('new_snapshot').$type<Record<string, unknown>>().default({}).notNull(),
    reason: text('reason').default('').notNull(),
    adminUid: text('admin_uid').notNull(),
    adminEmail: text('admin_email').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('sub_hist_company_idx').on(table.companyId)]
);

// Commercial Plan Catalog Change History
export const planChangeHistory = pgTable(
  'plan_change_history',
  {
    id: serial('id').primaryKey(),
    planId: integer('plan_id').notNull(),
    planName: text('plan_name').notNull(),
    actionType: text('action_type').notNull(), // 'created' | 'updated' | 'duplicated' | 'activated' | 'deactivated' | 'archived' | 'restored' | 'deleted'
    applyScope: text('apply_scope').default('new_only').notNull(), // 'new_only' | 'next_renewal' | 'immediate'
    affectedCompanyIds: jsonb('affected_company_ids').$type<number[]>().default([]).notNull(),
    changes: jsonb('changes').$type<Record<string, unknown>>().default({}).notNull(),
    reason: text('reason').default('').notNull(),
    adminUid: text('admin_uid').notNull(),
    adminEmail: text('admin_email').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('plan_hist_plan_idx').on(table.planId)]
);

// Terms & Conditions acceptance records for registration & compliance
export const termsAcceptanceRecords = pgTable(
  'terms_acceptance_records',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    userUid: text('user_uid').notNull(),
    userEmail: text('user_email').notNull(),
    termsVersion: text('terms_version').default('v1.0').notNull(),
    accepted: boolean('accepted').default(true).notNull(),
    ipAddress: text('ip_address').default('').notNull(),
    userAgent: text('user_agent').default('').notNull(),
    acceptedAt: timestamp('accepted_at').defaultNow().notNull(),
  },
  (table) => [index('terms_company_idx').on(table.companyId)]
);

// Isolated Public Live Demo Verification Records (completely separate from production/client face_templates)
// Enforces: 1 active successful verification per identifiable face unless deleted by Super Admin.
export const demoVerificationRecords = pgTable(
  'demo_verification_records',
  {
    id: serial('id').primaryKey(),
    recordCode: text('record_code').notNull().unique(),
    encryptedEmbedding: text('encrypted_embedding'),
    iv: text('iv'),
    authTag: text('auth_tag'),
    embeddingDim: integer('embedding_dim').default(512).notNull(),
    hasNeuralDescriptor: boolean('has_neural_descriptor').default(true).notNull(),
    status: text('status').default('active').notNull(), // 'active' | 'deleted'
    qualityScore: doublePrecision('quality_score').default(0).notNull(),
    livenessScore: doublePrecision('liveness_score').default(0).notNull(),
    livenessPassed: boolean('liveness_passed').default(false).notNull(),
    challengesCompleted: jsonb('challenges_completed').$type<string[]>().default([]).notNull(),
    voiceLanguage: text('voice_language').default('en').notNull(),
    consentAccepted: boolean('consent_accepted').default(true).notNull(),
    consentVersion: text('consent_version').default('demo-v1.0').notNull(),
    blockedAttemptCount: integer('blocked_attempt_count').default(0).notNull(),
    lastBlockedAt: timestamp('last_blocked_at'),
    clientSessionId: text('client_session_id').default('').notNull(),
    ipAddress: text('ip_address').default('').notNull(),
    userAgent: text('user_agent').default('').notNull(),
    verifiedAt: timestamp('verified_at').defaultNow().notNull(),
    deletedAt: timestamp('deleted_at'),
    deletedByUid: text('deleted_by_uid'),
    deletedByEmail: text('deleted_by_email'),
    deletionReason: text('deletion_reason'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('demo_ver_rec_status_idx').on(table.status),
    index('demo_ver_rec_verified_at_idx').on(table.verifiedAt),
  ]
);

// Public Demo Verification Attempt Ledger (enrollments, repeat blocks, failed quality/liveness)
export const demoVerificationAttempts = pgTable(
  'demo_verification_attempts',
  {
    id: serial('id').primaryKey(),
    attemptCode: text('attempt_code').notNull().unique(),
    recordId: integer('record_id').references(() => demoVerificationRecords.id, { onDelete: 'set null' }),
    matchedRecordId: integer('matched_record_id'),
    outcome: text('outcome').notNull(), // 'verified_enrolled' | 'blocked_already_verified' | 'rejected_consent' | 'rejected_quality' | 'rejected_liveness' | 'error'
    similarityScore: doublePrecision('similarity_score'),
    qualityScore: doublePrecision('quality_score').default(0).notNull(),
    livenessScore: doublePrecision('liveness_score').default(0).notNull(),
    errorCode: text('error_code').default('').notNull(),
    reason: text('reason').default('').notNull(),
    voiceLanguage: text('voice_language').default('en').notNull(),
    challengesCompleted: jsonb('challenges_completed').$type<string[]>().default([]).notNull(),
    ipAddress: text('ip_address').default('').notNull(),
    userAgent: text('user_agent').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('demo_ver_att_record_idx').on(table.recordId),
    index('demo_ver_att_outcome_idx').on(table.outcome),
    index('demo_ver_att_created_idx').on(table.createdAt),
  ]
);

// Immutable Super Admin Demo Deletion Audit History
export const demoDeletionLogs = pgTable(
  'demo_deletion_logs',
  {
    id: serial('id').primaryKey(),
    recordId: integer('record_id').notNull(),
    recordCode: text('record_code').notNull(),
    previousStatus: text('previous_status').notNull(),
    deletedByUid: text('deleted_by_uid').notNull(),
    deletedByEmail: text('deleted_by_email').default('').notNull(),
    reason: text('reason').notNull(),
    confirmed: boolean('confirmed').default(true).notNull(),
    erasedTemplate: boolean('erased_template').default(true).notNull(),
    verifiedAtSnapshot: timestamp('verified_at_snapshot'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('demo_del_logs_rec_idx').on(table.recordId)]
);

// Single-use server-issued challenge sessions bound to demo verification attempts
export const demoChallengeSessions = pgTable(
  'demo_challenge_sessions',
  {
    id: serial('id').primaryKey(),
    challengeId: text('challenge_id').notNull().unique(),
    clientSessionId: text('client_session_id').notNull(),
    nonceHash: text('nonce_hash').notNull(),
    requiredChallenges: jsonb('required_challenges').$type<string[]>().default([]).notNull(),
    ipHash: text('ip_hash').default('').notNull(),
    userAgentHash: text('user_agent_hash').default('').notNull(),
    status: text('status').default('issued').notNull(), // 'issued' | 'consumed' | 'expired'
    issuedAt: timestamp('issued_at').defaultNow().notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    consumedAt: timestamp('consumed_at'),
  },
  (table) => [
    index('demo_chal_sess_cid_idx').on(table.challengeId),
    index('demo_chal_sess_status_idx').on(table.status),
    index('demo_chal_sess_exp_idx').on(table.expiresAt),
  ]
);


