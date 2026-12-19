import type { ConditionConfig, ConditionRule } from '@flowforge/contracts';
import { interpolateValue, type ExecutionContext } from './template.js';

function isEmptyValue(val: unknown): boolean {
  if (val === null || val === undefined) return true;
  if (typeof val === 'string') return val.trim().length === 0;
  if (Array.isArray(val)) return val.length === 0;
  if (typeof val === 'object') return Object.keys(val as object).length === 0;
  return false;
}

function toNumber(val: unknown): number | null {
  if (typeof val === 'number' && !Number.isNaN(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

export function evaluateRule(rule: ConditionRule, context: ExecutionContext): boolean {
  const leftVal = interpolateValue(rule.left, context);
  const rightVal =
    typeof rule.right === 'string' ? interpolateValue(rule.right, context) : rule.right;

  switch (rule.operator) {
    case 'is_empty':
      return isEmptyValue(leftVal);
    case '==':
      // eslint-disable-next-line eqeqeq
      return leftVal == rightVal;
    case '!=':
      // eslint-disable-next-line eqeqeq
      return leftVal != rightVal;
    case '>': {
      const l = toNumber(leftVal);
      const r = toNumber(rightVal);
      return l !== null && r !== null && l > r;
    }
    case '>=': {
      const l = toNumber(leftVal);
      const r = toNumber(rightVal);
      return l !== null && r !== null && l >= r;
    }
    case '<': {
      const l = toNumber(leftVal);
      const r = toNumber(rightVal);
      return l !== null && r !== null && l < r;
    }
    case '<=': {
      const l = toNumber(leftVal);
      const r = toNumber(rightVal);
      return l !== null && r !== null && l <= r;
    }
    case 'contains': {
      if (Array.isArray(leftVal)) {
        return leftVal.includes(rightVal);
      }
      if (typeof leftVal === 'string' && rightVal !== undefined && rightVal !== null) {
        return leftVal.includes(String(rightVal));
      }
      return false;
    }
    case 'starts_with': {
      if (typeof leftVal === 'string' && rightVal !== undefined && rightVal !== null) {
        return leftVal.startsWith(String(rightVal));
      }
      return false;
    }
    default:
      return false;
  }
}

export function evaluateCondition(config: ConditionConfig, context: ExecutionContext): boolean {
  if (config.combinator === 'OR') {
    return config.rules.some((rule) => evaluateRule(rule, context));
  }
  return config.rules.every((rule) => evaluateRule(rule, context));
}
