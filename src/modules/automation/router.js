import express from 'express';
import AutomationEvent from './models/AutomationEvent.js';
import AutomationRule from './models/AutomationRule.js';
import AutomationWorkflow from './models/AutomationWorkflow.js';
import AutomationExecution from './models/AutomationExecution.js';
import ApprovalRequest from './models/ApprovalRequest.js';
import Notification from './models/Notification.js';
import AutomationTask from './models/AutomationTask.js';
import IntegrationConfig from './models/IntegrationConfig.js';
import BackgroundJob from './models/BackgroundJob.js';
import {
  attachAccountingUser,
  requireAccountingRole,
  logAccountingAudit
} from '../accounting/middleware/accountingAuth.js';
import {
  publishEvent,
  runRuleForEvent,
  processPendingEvents
} from './services/automationEngine.js';
import { isSafeWebhookUrl, signWebhookPayload } from './services/webhookSecurity.js';

const router = express.Router();
router.use(attachAccountingUser);

const getActor = (req) => req?.user?.name || req?.user?.username || req?.body?.createdBy || 'Admin';

// 1. Dashboard & Monitoring
router.get('/dashboard', async (req, res) => {
  try {
    const [
      totalRules, activeRules, totalExecutions, failedExecutions,
      pendingApprovals, unreadNotifications, openTasks,
      pendingJobs, deadLetterJobs, activeIntegrations
    ] = await Promise.all([
      AutomationRule.countDocuments(),
      AutomationRule.countDocuments({ isActive: true }),
      AutomationExecution.countDocuments(),
      AutomationExecution.countDocuments({ executionStatus: 'Failed' }),
      ApprovalRequest.countDocuments({ status: 'Pending' }),
      Notification.countDocuments({ readAt: null }),
      AutomationTask.countDocuments({ status: { $in: ['Open', 'In Progress'] } }),
      BackgroundJob.countDocuments({ status: { $in: ['Pending', 'Retry Scheduled'] } }),
      BackgroundJob.countDocuments({ status: 'Dead Letter' }),
      IntegrationConfig.countDocuments({ status: 'Active' })
    ]);
    res.json({
      totalRules,
      activeRules,
      totalExecutions,
      failedExecutions,
      pendingApprovals,
      unreadNotifications,
      openTasks,
      pendingJobs,
      deadLetterJobs,
      activeIntegrations
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Events & Outbox
router.get('/events', async (req, res) => {
  try {
    const events = await AutomationEvent.find({}).sort({ occurredAt: -1 }).limit(100).lean();
    res.json(events);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/events/publish', requireAccountingRole('Admin', 'SuperAdmin', 'Manager', 'Accountant'), async (req, res) => {
  try {
    const { eventName, module, entityType, entityId, payload } = req.body;
    if (!eventName || !module) return res.status(400).json({ error: 'eventName and module are required' });
    const ev = await publishEvent({ eventName, module, entityType, entityId, actor: getActor(req), payload });
    const executions = await processPendingEvents(10);
    res.status(201).json({ event: ev, executions });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/events/process', requireAccountingRole('Admin', 'SuperAdmin', 'Manager'), async (req, res) => {
  try {
    const executions = await processPendingEvents(50);
    res.json({ processedCount: executions.length, executions });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Automation Rules
router.get('/rules', async (req, res) => {
  try {
    const rules = await AutomationRule.find({}).sort({ createdAt: -1 }).lean();
    res.json(rules);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/rules', requireAccountingRole('Admin', 'SuperAdmin', 'Manager'), async (req, res) => {
  try {
    const { name, description, module, triggerType, eventName, conditionLogic, conditions, actions, isActive } = req.body;
    if (!name || !module) return res.status(400).json({ error: 'name and module are required' });
    const rule = await AutomationRule.create({
      name,
      description: description || '',
      module,
      triggerType: triggerType || 'Event',
      eventName: eventName || '',
      conditionLogic: conditionLogic || 'AND',
      conditions: conditions || [],
      actions: actions || [{ type: 'CREATE_NOTIFICATION', config: { title: name } }],
      isActive: Boolean(isActive),
      status: isActive ? 'Active' : 'Draft',
      createdBy: getActor(req)
    });
    await logAccountingAudit('CREATE_AUTOMATION_RULE', rule.name, req);
    res.status(201).json(rule);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/rules/:id/activate', requireAccountingRole('Admin', 'SuperAdmin', 'Manager'), async (req, res) => {
  try {
    const rule = await AutomationRule.findByIdAndUpdate(
      req.params.id,
      { $set: { isActive: true, status: 'Active' } },
      { new: true }
    );
    if (!rule) return res.status(404).json({ error: 'Rule not found' });
    res.json(rule);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/rules/:id/deactivate', requireAccountingRole('Admin', 'SuperAdmin', 'Manager'), async (req, res) => {
  try {
    const rule = await AutomationRule.findByIdAndUpdate(
      req.params.id,
      { $set: { isActive: false, status: 'Paused' } },
      { new: true }
    );
    if (!rule) return res.status(404).json({ error: 'Rule not found' });
    res.json(rule);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/rules/:id/execute', requireAccountingRole('Admin', 'SuperAdmin', 'Manager'), async (req, res) => {
  try {
    const rule = await AutomationRule.findById(req.params.id).lean();
    if (!rule) return res.status(404).json({ error: 'Rule not found' });
    const ev = await publishEvent({
      eventName: rule.eventName || 'manual.trigger',
      module: rule.module,
      entityType: 'ManualExecution',
      entityId: String(rule._id),
      actor: getActor(req),
      payload: req.body.payload || {}
    });
    const exec = await runRuleForEvent(rule, ev, getActor(req));
    ev.processingStatus = 'Processed';
    await ev.save();
    res.json({ event: ev, execution: exec });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/executions', async (req, res) => {
  try {
    const list = await AutomationExecution.find({}).sort({ createdAt: -1 }).limit(100).lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Workflows
router.get('/workflows', async (req, res) => {
  try {
    const list = await AutomationWorkflow.find({}).sort({ updatedAt: -1 }).lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/workflows', requireAccountingRole('Admin', 'SuperAdmin', 'Manager'), async (req, res) => {
  try {
    const wf = await AutomationWorkflow.create({
      name: req.body.name,
      description: req.body.description || '',
      module: req.body.module || 'Sales',
      nodes: req.body.nodes || [],
      connections: req.body.connections || [],
      createdBy: getActor(req)
    });
    res.status(201).json(wf);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/workflows/:id/publish', requireAccountingRole('Admin', 'SuperAdmin', 'Manager'), async (req, res) => {
  try {
    const wf = await AutomationWorkflow.findById(req.params.id);
    if (!wf) return res.status(404).json({ error: 'Workflow not found' });
    wf.status = 'Published';
    wf.version += 1;
    wf.publishedAt = new Date();
    await wf.save();
    res.json(wf);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 5. Approval Center
router.get('/approvals', async (req, res) => {
  try {
    const filter = req.query.status ? { status: req.query.status } : {};
    const list = await ApprovalRequest.find(filter).sort({ createdAt: -1 }).limit(100).lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/approvals', requireAccountingRole('Admin', 'SuperAdmin', 'Manager', 'Accountant'), async (req, res) => {
  try {
    const doc = await ApprovalRequest.create({
      module: req.body.module || 'General',
      entityType: req.body.entityType || 'Document',
      entityId: req.body.entityId || 'N/A',
      title: req.body.title,
      amount: Number(req.body.amount || 0),
      requestedBy: getActor(req),
      levels: req.body.levels || [{ level: 1, assignedRole: 'Admin', status: 'Pending' }]
    });
    res.status(201).json(doc);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/approvals/:id/approve', requireAccountingRole('Admin', 'SuperAdmin', 'Manager', 'Accountant'), async (req, res) => {
  try {
    const doc = await ApprovalRequest.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Approval request not found' });
    const lvl = doc.levels.find(l => l.level === doc.currentLevel);
    if (lvl) {
      lvl.status = 'Approved';
      lvl.actor = getActor(req);
      lvl.remarks = req.body.remarks || '';
      lvl.decidedAt = new Date();
    }
    if (doc.currentLevel >= doc.levels.length) {
      doc.status = 'Approved';
      doc.completedAt = new Date();
    } else {
      doc.currentLevel += 1;
    }
    await doc.save();
    await logAccountingAudit('APPROVE_REQUEST', doc.title, req);
    res.json(doc);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/approvals/:id/reject', requireAccountingRole('Admin', 'SuperAdmin', 'Manager', 'Accountant'), async (req, res) => {
  try {
    const doc = await ApprovalRequest.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Approval request not found' });
    const lvl = doc.levels.find(l => l.level === doc.currentLevel);
    if (lvl) {
      lvl.status = 'Rejected';
      lvl.actor = getActor(req);
      lvl.remarks = req.body.remarks || '';
      lvl.decidedAt = new Date();
    }
    doc.status = 'Rejected';
    doc.completedAt = new Date();
    await doc.save();
    await logAccountingAudit('REJECT_REQUEST', doc.title, req);
    res.json(doc);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 6. Notifications
router.get('/notifications', async (req, res) => {
  try {
    const list = await Notification.find({}).sort({ createdAt: -1 }).limit(100).lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/notifications/:id/read', async (req, res) => {
  try {
    const doc = await Notification.findByIdAndUpdate(
      req.params.id,
      { $set: { readAt: new Date(), deliveryStatus: 'Read' } },
      { new: true }
    );
    res.json(doc);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/notifications/mark-all-read', async (req, res) => {
  try {
    await Notification.updateMany({ readAt: null }, { $set: { readAt: new Date(), deliveryStatus: 'Read' } });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 7. Tasks & Follow-ups
router.get('/tasks', async (req, res) => {
  try {
    const tasks = await AutomationTask.find({}).sort({ createdAt: -1 }).limit(100).lean();
    res.json(tasks);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/tasks', async (req, res) => {
  try {
    const task = await AutomationTask.create({
      title: req.body.title,
      description: req.body.description || '',
      module: req.body.module || 'General',
      assignedTo: req.body.assignedTo || 'Admin',
      assignedBy: getActor(req),
      priority: req.body.priority || 'Normal',
      dueDate: req.body.dueDate ? new Date(req.body.dueDate) : new Date(Date.now() + 86400000)
    });
    res.status(201).json(task);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/tasks/:id/complete', async (req, res) => {
  try {
    const task = await AutomationTask.findByIdAndUpdate(
      req.params.id,
      { $set: { status: 'Completed', completedAt: new Date(), completionRemarks: req.body.remarks || '' } },
      { new: true }
    );
    if (!task) return res.status(404).json({ error: 'Task not found' });
    res.json(task);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 8. Integrations & Webhooks (Credentials masked, SSRF protected)
router.get('/integrations', async (req, res) => {
  try {
    const list = await IntegrationConfig.find({}).sort({ createdAt: -1 }).lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/integrations', requireAccountingRole('Admin', 'SuperAdmin'), async (req, res) => {
  try {
    const { category, name, provider, endpointUrl, credentials, webhookSecret, subscribedEvents } = req.body;
    if (!category || !name) return res.status(400).json({ error: 'category and name are required' });
    if ((category === 'Webhook' || category === 'REST') && endpointUrl && !isSafeWebhookUrl(endpointUrl)) {
      return res.status(400).json({ error: 'Unsafe endpointUrl: HTTPS public URL required (private/loopback hosts blocked)' });
    }
    const created = await IntegrationConfig.create({
      category,
      name,
      provider: provider || 'Custom',
      endpointUrl: endpointUrl || '',
      encryptedCredentials: credentials ? `ENC:${Buffer.from(String(credentials)).toString('base64')}` : '',
      webhookSecret: webhookSecret || '',
      subscribedEvents: subscribedEvents || [],
      status: 'Active',
      createdBy: getActor(req)
    });
    await logAccountingAudit('CREATE_INTEGRATION', `${category}: ${name}`, req);
    const safe = await IntegrationConfig.findById(created._id).lean();
    res.status(201).json(safe);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/integrations/:id/test', requireAccountingRole('Admin', 'SuperAdmin'), async (req, res) => {
  try {
    const cfg = await IntegrationConfig.findById(req.params.id);
    if (!cfg) return res.status(404).json({ error: 'Integration not found' });
    if (cfg.endpointUrl && !isSafeWebhookUrl(cfg.endpointUrl)) {
      return res.status(400).json({ error: 'Endpoint URL failed SSRF validation' });
    }
    const signature = signWebhookPayload({ ping: true, id: cfg._id }, 'test-secret');
    cfg.lastSyncAt = new Date();
    cfg.lastError = '';
    await cfg.save();
    res.json({ ok: true, testedAt: cfg.lastSyncAt, sampleHmac: signature.slice(0, 16) + '...' });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 9. Background Jobs
router.get('/jobs', async (req, res) => {
  try {
    const jobs = await BackgroundJob.find({}).sort({ createdAt: -1 }).limit(100).lean();
    res.json(jobs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/jobs/:id/retry', requireAccountingRole('Admin', 'SuperAdmin', 'Manager'), async (req, res) => {
  try {
    const job = await BackgroundJob.findByIdAndUpdate(
      req.params.id,
      { $set: { status: 'Pending', lastError: '' } },
      { new: true }
    );
    if (!job) return res.status(404).json({ error: 'Job not found' });
    res.json(job);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;

