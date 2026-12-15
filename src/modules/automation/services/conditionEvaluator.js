function getNestedValue(obj, path) {
  if (!obj || !path) return undefined;
  return String(path).split('.').reduce((acc, part) => (acc != null ? acc[part] : undefined), obj);
}

export function evaluateSingleCondition(payload = {}, condition = {}) {
  const actual = getNestedValue(payload, condition.field);
  const expected = condition.value;
  const op = String(condition.operator || 'equals').toLowerCase();

  switch (op) {
    case 'equals':
      return String(actual ?? '') === String(expected ?? '');
    case 'not_equals':
      return String(actual ?? '') !== String(expected ?? '');
    case 'gt':
      return Number(actual) > Number(expected);
    case 'lt':
      return Number(actual) < Number(expected);
    case 'gte':
      return Number(actual) >= Number(expected);
    case 'lte':
      return Number(actual) <= Number(expected);
    case 'contains':
      return String(actual ?? '').toLowerCase().includes(String(expected ?? '').toLowerCase());
    case 'not_contains':
      return !String(actual ?? '').toLowerCase().includes(String(expected ?? '').toLowerCase());
    case 'is_empty':
      return actual === undefined || actual === null || String(actual).trim() === '';
    case 'is_not_empty':
      return actual !== undefined && actual !== null && String(actual).trim() !== '';
    default:
      return false;
  }
}

export function evaluateConditions(payload = {}, conditions = [], logic = 'AND') {
  if (!Array.isArray(conditions) || conditions.length === 0) return true;
  if (String(logic).toUpperCase() === 'OR') {
    return conditions.some(c => evaluateSingleCondition(payload, c));
  }
  return conditions.every(c => evaluateSingleCondition(payload, c));
}

