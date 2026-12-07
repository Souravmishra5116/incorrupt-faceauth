import crypto from 'node:crypto';
import { Router } from 'express';
import { eq, and, desc } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  documentation,
  sdkVersions,
  supportTickets,
  ticketMessages,
  notifications,
  companies,
  platformCompanyProfile,
  websiteEnquiries,
} from '../../db/schema.ts';
import {
  requireAuth,
  requireCompanyContext,
  requireSuperAdmin,
  type AuthRequest,
} from '../middleware/auth.ts';
import { buildSdkPackageZip, type SupportedSdkPlatform } from '../services/sdkPackager.ts';
import { createNotification } from '../services/auditService.ts';

export const opsRouter = Router();

const ENQUIRY_REASONS = new Set([
  'FaceAuth SDK Enquiry',
  'Subscription Plan Enquiry',
  'Pricing Enquiry',
  'Technical Support',
  'SDK Integration Help',
  'Payment Related',
  'Partnership / Business Enquiry',
  'Other',
]);

// Public Company Profile & Dynamic Contact Info (sourced from Owner settings)
opsRouter.get('/company-profile', async (_req, res) => {
  try {
    const [profile] = await db.select().from(platformCompanyProfile).orderBy(platformCompanyProfile.id).limit(1);
    if (!profile) {
      return res.json({
        profile: {
          companyName: 'INCORRUPT PRIVATE LIMITED',
          companyLogoUrl: '',
          gstNumber: '',
          cinNumber: '',
          registeredOfficeAddress: '',
          businessContactNumber: '',
          whatsappNumber: '',
          whatsappDigits: '',
          whatsappConfigured: false,
          defaultWhatsappMessage:
            'Hello INCORRUPT PRIVATE LIMITED, I visited your website and would like to know more about your FaceAuth SDK.',
          officialEmail: '',
          supportEmail: '',
          websiteUrl: '',
          businessHours: 'Mon – Sat · 09:30 AM – 06:30 PM IST',
          contactPersonName: '',
          companyDescription: '',
        },
      });
    }
    const whatsappDigits = (profile.whatsappNumber || '').replace(/\D/g, '');
    res.json({
      profile: {
        companyName: profile.companyName,
        companyLogoUrl: profile.companyLogoUrl,
        gstNumber: profile.gstNumber,
        cinNumber: profile.cinNumber,
        registeredOfficeAddress: profile.registeredOfficeAddress,
        businessContactNumber: profile.businessContactNumber,
        whatsappNumber: profile.whatsappNumber,
        whatsappDigits,
        whatsappConfigured: whatsappDigits.length >= 8,
        defaultWhatsappMessage: profile.defaultWhatsappMessage,
        officialEmail: profile.officialEmail,
        supportEmail: profile.supportEmail,
        websiteUrl: profile.websiteUrl,
        businessHours: profile.businessHours,
        contactPersonName: profile.contactPersonName,
        companyDescription: profile.companyDescription,
      },
    });
  } catch (err) {
    console.error('GET /api/company-profile error:', err);
    res.status(500).json({ error: 'Failed to load company profile' });
  }
});

// Public Website Contact Us / Pre-Enquiry Submission
opsRouter.post('/enquiries', async (req, res) => {
  try {
    const { visitorName, email, mobileNumber, reason, message, sourceChannel } = req.body as {
      visitorName?: string;
      email?: string;
      mobileNumber?: string;
      reason?: string;
      message?: string;
      sourceChannel?: string;
    };

    const cleanReason = (reason || '').trim();
    const cleanName = (visitorName || '').trim();
    const cleanEmail = (email || '').trim();
    const cleanMobile = (mobileNumber || '').trim();
    const cleanMessage = (message || '').trim();

    if (!cleanReason) {
      return res.status(400).json({ error: 'Please select an enquiry reason.' });
    }
    if (!ENQUIRY_REASONS.has(cleanReason) && cleanReason.length < 3) {
      return res.status(400).json({ error: 'Invalid enquiry reason.' });
    }
    if (!cleanName || cleanName.length < 2) {
      return res.status(400).json({ error: 'Your name (at least 2 characters) is required.' });
    }
    if (!cleanEmail && !cleanMobile) {
      return res.status(400).json({ error: 'Please provide an email address or mobile number so we can reply.' });
    }
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    if (!cleanMessage || cleanMessage.length < 5) {
      return res.status(400).json({ error: 'Please enter a brief message (at least 5 characters).' });
    }

    const enquiryCode = `ENQ-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const [created] = await db
      .insert(websiteEnquiries)
      .values({
        enquiryCode,
        visitorName: cleanName.slice(0, 120),
        email: cleanEmail.slice(0, 160),
        mobileNumber: cleanMobile.slice(0, 32),
        reason: cleanReason.slice(0, 100),
        message: cleanMessage.slice(0, 2000),
        sourceChannel: sourceChannel === 'whatsapp_intent' ? 'whatsapp_intent' : 'contact_form',
        status: 'new',
      })
      .returning();

    res.status(201).json({
      enquiry: {
        id: created.id,
        enquiryCode: created.enquiryCode,
        reason: created.reason,
        status: created.status,
        createdAt: created.createdAt,
      },
      message: `Enquiry ${created.enquiryCode} recorded. Our team will respond shortly.`,
    });
  } catch (err) {
    console.error('POST /api/enquiries error:', err);
    res.status(500).json({ error: 'Failed to submit contact enquiry' });
  }
});

// Public & client documentation
opsRouter.get('/docs', async (_req, res) => {
  try {
    const rows = await db
      .select()
      .from(documentation)
      .where(eq(documentation.published, true))
      .orderBy(documentation.sortOrder);
    res.json({ docs: rows });
  } catch (err) {
    console.error('Get docs error:', err);
    res.status(500).json({ error: 'Failed to load documentation' });
  }
});

opsRouter.get('/admin/docs', requireAuth, requireSuperAdmin, async (_req, res) => {
  const rows = await db.select().from(documentation).orderBy(documentation.sortOrder);
  res.json({ docs: rows });
});

opsRouter.post('/admin/docs', requireAuth, requireSuperAdmin, async (req, res) => {
  try {
    const b = req.body as Record<string, unknown>;
    if (typeof b.title !== 'string' || typeof b.contentMarkdown !== 'string') {
      return res.status(400).json({ error: 'Title and markdown content are required.' });
    }
    const slug =
      (typeof b.slug === 'string' && b.slug.trim()) ||
      `${b.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
    const [created] = await db
      .insert(documentation)
      .values({
        slug,
        title: b.title.trim(),
        category: typeof b.category === 'string' ? b.category : 'General',
        sdkPlatform: typeof b.sdkPlatform === 'string' ? b.sdkPlatform : 'all',
        sdkVersion: typeof b.sdkVersion === 'string' ? b.sdkVersion : '2.4.0',
        summary: typeof b.summary === 'string' ? b.summary : '',
        contentMarkdown: b.contentMarkdown,
        codeExample: typeof b.codeExample === 'string' ? b.codeExample : '',
        pdfGuideUrl: typeof b.pdfGuideUrl === 'string' ? b.pdfGuideUrl : '',
        sortOrder: Number(b.sortOrder || 10),
        published: b.published !== undefined ? Boolean(b.published) : true,
      })
      .returning();
    res.status(201).json({ doc: created });
  } catch (err) {
    console.error('Create doc error:', err);
    res.status(500).json({ error: 'Failed to create documentation article' });
  }
});

opsRouter.patch('/admin/docs/:id', requireAuth, requireSuperAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body as Record<string, unknown>;
    const [existing] = await db.select().from(documentation).where(eq(documentation.id, id)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Documentation article not found' });

    const [updated] = await db
      .update(documentation)
      .set({
        title: typeof b.title === 'string' ? b.title.trim() : existing.title,
        category: typeof b.category === 'string' ? b.category : existing.category,
        sdkPlatform: typeof b.sdkPlatform === 'string' ? b.sdkPlatform : existing.sdkPlatform,
        sdkVersion: typeof b.sdkVersion === 'string' ? b.sdkVersion : existing.sdkVersion,
        summary: typeof b.summary === 'string' ? b.summary : existing.summary,
        contentMarkdown:
          typeof b.contentMarkdown === 'string' ? b.contentMarkdown : existing.contentMarkdown,
        codeExample: typeof b.codeExample === 'string' ? b.codeExample : existing.codeExample,
        published: b.published !== undefined ? Boolean(b.published) : existing.published,
        updatedAt: new Date(),
      })
      .where(eq(documentation.id, id))
      .returning();
    res.json({ doc: updated });
  } catch (err) {
    console.error('Update doc error:', err);
    res.status(500).json({ error: 'Failed to update documentation' });
  }
});

opsRouter.delete('/admin/docs/:id', requireAuth, requireSuperAdmin, async (req, res) => {
  await db.delete(documentation).where(eq(documentation.id, Number(req.params.id)));
  res.json({ deleted: true });
});

// SDK Versions & Real ZIP Downloads
opsRouter.get('/sdk-versions', async (_req, res) => {
  const rows = await db.select().from(sdkVersions).orderBy(desc(sdkVersions.releasedAt));
  res.json({ sdkVersions: rows });
});

opsRouter.get('/sdk-download/:platform', async (req, res) => {
  const platform = req.params.platform as SupportedSdkPlatform;
  const allowed: SupportedSdkPlatform[] = ['web', 'android', 'ios', 'flutter', 'react-native'];
  if (!allowed.includes(platform)) {
    return res.status(400).json({ error: 'Unsupported SDK platform' });
  }
  try {
    const versionRows = await db
      .select()
      .from(sdkVersions)
      .where(and(eq(sdkVersions.platform, platform), eq(sdkVersions.isLatest, true)))
      .limit(1);
    const version = versionRows[0]?.version || '2.4.0';
    const pkg = await buildSdkPackageZip(platform, version);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${pkg.filename}"`);
    res.send(pkg.buffer);
  } catch (err) {
    console.error('SDK download error:', err);
    res.status(500).json({ error: 'Failed to build SDK archive' });
  }
});

// Support Tickets (Client Portal)
opsRouter.get('/portal/tickets', requireAuth, requireCompanyContext, async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const tickets = await db
      .select()
      .from(supportTickets)
      .where(eq(supportTickets.companyId, companyId))
      .orderBy(desc(supportTickets.updatedAt));
    const messages = await db.select().from(ticketMessages).orderBy(ticketMessages.createdAt);

    res.json({
      tickets: tickets.map((t) => ({
        ...t,
        messages: messages.filter((m) => m.ticketId === t.id),
      })),
    });
  } catch (err) {
    console.error('List tickets error:', err);
    res.status(500).json({ error: 'Failed to load support tickets' });
  }
});

opsRouter.post('/portal/tickets', requireAuth, requireCompanyContext, async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const { subject, category, priority, message } = req.body as {
      subject?: string;
      category?: string;
      priority?: string;
      message?: string;
    };
    if (!subject || !message) {
      return res.status(400).json({ error: 'Subject and initial message are required.' });
    }
    const [ticket] = await db
      .insert(supportTickets)
      .values({
        companyId,
        createdByUid: req.dbUser!.uid,
        subject: subject.trim(),
        category: category || 'technical',
        priority: priority || 'medium',
        status: 'open',
      })
      .returning();

    await db.insert(ticketMessages).values({
      ticketId: ticket.id,
      senderUid: req.dbUser!.uid,
      senderRole: req.dbUser!.role,
      message: message.trim(),
    });

    res.status(201).json({ ticket });
  } catch (err) {
    console.error('Create ticket error:', err);
    res.status(500).json({ error: 'Failed to open support ticket' });
  }
});

opsRouter.post('/portal/tickets/:id/reply', requireAuth, requireCompanyContext, async (req: AuthRequest, res) => {
  try {
    const companyId = req.companyContext!.company.id;
    const ticketId = Number(req.params.id);
    const { message } = req.body as { message?: string };
    if (!message || !message.trim()) return res.status(400).json({ error: 'Message is required.' });

    const [ticket] = await db
      .select()
      .from(supportTickets)
      .where(and(eq(supportTickets.id, ticketId), eq(supportTickets.companyId, companyId)))
      .limit(1);
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });

    const [msg] = await db
      .insert(ticketMessages)
      .values({
        ticketId,
        senderUid: req.dbUser!.uid,
        senderRole: req.dbUser!.role,
        message: message.trim(),
      })
      .returning();

    await db
      .update(supportTickets)
      .set({ updatedAt: new Date() })
      .where(eq(supportTickets.id, ticketId));

    res.status(201).json({ message: msg });
  } catch (err) {
    console.error('Reply ticket error:', err);
    res.status(500).json({ error: 'Failed to reply to ticket' });
  }
});

// Admin Support Ticket Desk
opsRouter.get('/admin/tickets', requireAuth, requireSuperAdmin, async (_req, res) => {
  try {
    const rows = await db
      .select({
        ticket: supportTickets,
        companyName: companies.name,
      })
      .from(supportTickets)
      .innerJoin(companies, eq(supportTickets.companyId, companies.id))
      .orderBy(desc(supportTickets.updatedAt));
    const messages = await db.select().from(ticketMessages).orderBy(ticketMessages.createdAt);
    res.json({
      tickets: rows.map((r) => ({
        ...r.ticket,
        companyName: r.companyName,
        messages: messages.filter((m) => m.ticketId === r.ticket.id),
      })),
    });
  } catch (err) {
    console.error('Admin tickets error:', err);
    res.status(500).json({ error: 'Failed to load tickets' });
  }
});

opsRouter.post('/admin/tickets/:id/reply', requireAuth, requireSuperAdmin, async (req: AuthRequest, res) => {
  try {
    const ticketId = Number(req.params.id);
    const { message, status } = req.body as { message?: string; status?: string };
    const [ticket] = await db
      .select()
      .from(supportTickets)
      .where(eq(supportTickets.id, ticketId))
      .limit(1);
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });

    if (message && message.trim()) {
      await db.insert(ticketMessages).values({
        ticketId,
        senderUid: req.dbUser!.uid,
        senderRole: 'super_admin',
        message: message.trim(),
      });
    }

    const [updated] = await db
      .update(supportTickets)
      .set({
        status: status || (ticket.status === 'open' ? 'in_progress' : ticket.status),
        updatedAt: new Date(),
      })
      .where(eq(supportTickets.id, ticketId))
      .returning();

    await createNotification({
      companyId: ticket.companyId,
      title: 'Support Ticket Updated',
      message: `Support responded to "${ticket.subject}".`,
      type: 'info',
    });

    res.json({ ticket: updated });
  } catch (err) {
    console.error('Admin reply ticket error:', err);
    res.status(500).json({ error: 'Failed to reply to ticket' });
  }
});

// Notifications
opsRouter.get('/portal/notifications', requireAuth, requireCompanyContext, async (req: AuthRequest, res) => {
  const companyId = req.companyContext!.company.id;
  const rows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.companyId, companyId))
    .orderBy(desc(notifications.createdAt))
    .limit(50);
  res.json({ notifications: rows });
});

opsRouter.post('/portal/notifications/read-all', requireAuth, requireCompanyContext, async (req: AuthRequest, res) => {
  const companyId = req.companyContext!.company.id;
  await db
    .update(notifications)
    .set({ isRead: true })
    .where(eq(notifications.companyId, companyId));
  res.json({ ok: true });
});
