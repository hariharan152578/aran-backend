import jwt from 'jsonwebtoken';
import User from '../../../models/User.js';
import AuditLog from '../../admin/models/AuditLog.js';

/**
 * Attaches authenticated user from Bearer JWT if provided.
 * If ENFORCE_RBAC=true, rejects unauthenticated requests.
 */
export const attachPurchaseUser = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'supersecret_aran_erp_jwt_key_12345');
      const user = await User.findById(decoded.id).select('-password').lean();
      if (user) req.user = user;
    }
    if (process.env.PURCHASE_ENFORCE_AUTH === 'true' && !req.user) {
      return res.status(401).json({ error: 'Authentication required for Purchase operations' });
    }
    next();
  } catch (err) {
    if (process.env.PURCHASE_ENFORCE_AUTH === 'true') {
      return res.status(401).json({ error: 'Invalid or expired authentication token' });
    }
    next();
  }
};

export const requirePurchaseRole = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      if (process.env.PURCHASE_ENFORCE_AUTH === 'true') {
        return res.status(401).json({ error: 'Authentication required' });
      }
      return next();
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Role "${req.user.role}" is not permitted to perform this purchase action`
      });
    }
    next();
  };
};

export const logPurchaseAudit = async (action, details, req) => {
  try {
    const actor = req?.user?.name || req?.user?.username || req?.body?.createdBy || 'System';
    await AuditLog.create({
      action,
      module: 'Purchases',
      user: actor,
      details: typeof details === 'string' ? details : JSON.stringify(details)
    });
  } catch (err) {
    console.warn('Purchase AuditLog failed:', err.message);
  }
};

