export const AI_AUTHORITY = Object.freeze({
  OBSERVE: 0,
  RECOMMEND: 1,
  PREPARE: 2,
  APPROVED_EXECUTION: 3,
  BOUNDED_AUTOMATION: 4,
  UNRESTRICTED: 5
});

const PROTECTED_ACTIONS = new Set([
  'PAYMENT',
  'REFUND',
  'PAYOUT',
  'LEGAL_ACCEPTANCE',
  'SAFETY_DECISION',
  'ACCOUNT_RECOVERY',
  'ROLE_CHANGE',
  'MARKET_ACTIVATION',
  'PROVIDER_SUSPENSION'
]);

export function authorizeAIAction(input = {}) {
  const level = Number(input.authorityLevel);

  if (!Number.isInteger(level) || level < 0 || level > 4) {
    return { allowed: false, reason: 'Invalid or prohibited authority level.' };
  }

  if (PROTECTED_ACTIONS.has(input.action)) {
    return {
      allowed: false,
      requiresHumanApproval: true,
      reason: 'Protected action requires authorized human approval.'
    };
  }

  if (level < 3) {
    return {
      allowed: false,
      requiresHumanApproval: false,
      reason: 'AI authority does not permit execution.'
    };
  }

  return {
    allowed: true,
    requiresHumanApproval: input.humanApprovalRequired === true
  };
}
