import crypto from 'crypto';
import AutomationEvent from '../models/AutomationEvent.js';
import AutomationRule from '../models/AutomationRule.js';
import AutomationExecution from '../models/AutomationExecution.js';
import Notification from '../models/Notification.js';
import AutomationTask from '../models/AutomationTask.js';
import ApprovalRequest from '../models/ApprovalRequest.js';
import BackgroundJob from '../models/BackgroundJob.js';
import { evaluateConditions } from './conditionEvaluator.js';
import { isSafeWebhookUrl } from './webhookSecurity.js';

export async function publishEvent({
  eventName,
  module,
  entityType = '',
  entityId = '',
  actor = 'System',
  payload = {},
  idempotencyKey
}) {
  if (idempotencyKey) {
    const existing = await AutomationEvent.findOne({ idempotencyKey }).lean();
    if (existing) return existing;
  }

  return AutomationEvent.create({
    eventName,
    module,
    entityType,
    entityId: String(entityId || ''),
    actor,
    payload,
    correlationId: crypto.randomUUID(),
    idempotencyKey: idempotencyKey || undefined,
    processingStatus: 'Pending'
  });
}

async function executeAction(action, event, actor = 'Automation') {
  const cfg = action.config || {};
  const payload = event.payload || {};

  switch (action.type) {
    case 'CREATE_NOTIFICATION':
      return Notification.create({
        recipientRole: cfg.recipientRole || 'Admin',
        title: cfg.title || `Event: ${event.eventName}`,
        message: cfg.message || `${event.module} triggered ${event.eventName} (${event.entityId})`,
        channel: cfg.channel || 'InApp',
        priority: cfg.priority || 'Normal',
        relatedEntityType: event.entityType,
        relatedEntityId: event.entityId
      });

    case 'CREATE_TASK':
      return AutomationTask.create({
        title: cfg.title || `Follow up: ${event.eventName}`,
        description: cfg.description || `Auto-created for ${event.entityType} ${event.entityId}`,
        module: event.module,
        entityType: event.entityType,
        entityId: event.entityId,
        assignedTo: cfg.assignedTo || 'Admin',
        assignedBy: actor,
        priority: cfg.priority || 'Normal',
        dueDate: new Date(Date.now() + Number(cfg.dueDays || 2) * 86400000)
      });

    case 'CREATE_APPROVAL':
      return ApprovalRequest.create({
        module: event.module,
        entityType: event.entityType || 'Document',
        entityId: event.entityId || 'N/A',
        title: cfg.title || `Approval required for ${event.eventName}`,
        amount: Number(payload.amount || payload.grandTotal || 0),
        requestedBy: event.actor || actor,
        levels: [{ level: 1, assignedRole: cfg.assignedRole || 'Admin', status: 'Pending' }]
      });

    case 'QUEUE_WEBHOOK':
      if (!isSafeWebhookUrl(cfg.endpointUrl)) {
        throw new Error('Blocked unsafe webhook URL (HTTPS & public host required)');
      }
      return BackgroundJob.create({
        jobType: 'WEBHOOK_DELIVERY',
        jobName: `Webhook ${event.eventName}`,
        payload: { endpointUrl: cfg.endpointUrl, eventName: event.eventName, data: payload },
        status: 'Pending',
        idempotencyKey: `WH_${event._id}_${cfg.endpointUrl}`
      });

    case 'LOG_ONLY':
    default:
      return { logged: true, eventName: event.eventName };
  }
}

export async function runRuleForEvent(rule, event, actor = 'Automation') {
  const matched = evaluateConditions(event.payload, rule.conditions, rule.conditionLogic);
  if (!matched) return null;

  const executedActions = [];
  const failedActions = [];

  for (const act of rule.actions || []) {
    try {
      const res = await executeAction(act, event, actor);
      executedActions.push({ type: act.type, resultId: res?._id || 'ok' });
    } catch (err) {
      failedActions.push({ type: act.type, error: err.message });
    }
  }

  const executionStatus = failedActions.length === 0
    ? 'Success'
    : executedActions.length > 0
      ? 'Partial'
      : 'Failed';

  return AutomationExecution.create({
    ruleId: rule._id,
    ruleName: rule.name,
    eventId: event._id,
    eventName: event.eventName,
    executionStatus,
    matchedConditions: true,
    executedActions,
    failedActions,
    errorDetails: failedActions.map(f => f.error).join('; '),
    completedAt: new Date()
  });
}

export async function processPendingEvents(limit = 25) {
  const events = await AutomationEvent.find({ processingStatus: 'Pending' })
    .sort({ occurredAt: 1 })
    .limit(limit);

  const results = [];
  for (const ev of events) {
    ev.processingStatus = 'Processing';
    ev.attempts += 1;
    await ev.save();

    try {
      const rules = await AutomationRule.find({
        isActive: true,
        triggerType: 'Event',
        eventName: ev.eventName
      }).lean();

      for (const rule of rules) {
        const exec = await runRuleForEvent(rule, ev);
        if (exec) results.push(exec);
      }
      ev.processingStatus = 'Processed';
      await ev.save();
    } catch (err) {
      ev.processingStatus = 'Failed';
      ev.lastError = err.message;
      ev.nextRetryAt = new Date(Date.now() + 60000);
      await ev.save();
    }
  }
  return results;
}

