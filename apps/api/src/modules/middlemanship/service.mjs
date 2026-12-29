import { randomUUID } from 'node:crypto';

export const MASTER_STATUSES = Object.freeze([
  'DRAFT',
  'REQUESTED',
  'MATCHING',
  'QUOTED',
  'ACCEPTED',
  'CONFIRMED',
  'IN_PROGRESS',
  'COMPLETED',
  'SETTLED',
  'CANCELLED',
  'EXPIRED',
  'DISPUTED',
  'REFUND_PENDING',
  'REFUNDED',
  'FAILED',
  'ON_HOLD'
]);

const TRANSITIONS = {
  DRAFT: ['REQUESTED', 'CANCELLED'],
  REQUESTED: ['MATCHING', 'CANCELLED', 'ON_HOLD'],
  MATCHING: ['QUOTED', 'CANCELLED', 'ON_HOLD'],
  QUOTED: ['ACCEPTED', 'MATCHING', 'CANCELLED'],
  ACCEPTED: ['CONFIRMED', 'CANCELLED', 'ON_HOLD'],
  CONFIRMED: ['IN_PROGRESS', 'CANCELLED', 'ON_HOLD'],
  IN_PROGRESS: ['COMPLETED', 'DISPUTED', 'ON_HOLD', 'FAILED'],
  COMPLETED: ['SETTLED', 'DISPUTED', 'REFUND_PENDING'],
  SETTLED: ['DISPUTED'],
  REFUND_PENDING: ['REFUNDED', 'FAILED'],
  DISPUTED: ['REFUND_PENDING', 'SETTLED', 'ON_HOLD'],
  ON_HOLD: ['MATCHING', 'CONFIRMED', 'IN_PROGRESS', 'CANCELLED'],
  EXPIRED: [],
  CANCELLED: [],
  REFUNDED: [],
  FAILED: []
};

export function createMasterCase(input = {}) {
  if (!input.customerId) {
    throw new TypeError('Customer identity is required.');
  }

  if (!input.needId) {
    throw new TypeError('A linked need is required.');
  }

  return {
    id: randomUUID(),
    caseNumber: `UM-${randomUUID().slice(0, 10).toUpperCase()}`,
    customerId: input.customerId,
    needId: input.needId,
    status: 'REQUESTED',
    assignments: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

export function addAssignment(masterCase, input = {}) {
  if (!masterCase || !Array.isArray(masterCase.assignments)) {
    throw new TypeError('Valid master case required.');
  }

  if (!input.serviceCategory || !input.providerId) {
    throw new TypeError('Service category and provider are required.');
  }

  const assignment = {
    id: randomUUID(),
    serviceCategory: input.serviceCategory,
    providerId: input.providerId,
    contractingModel: input.contractingModel ?? 'FACILITATOR',
    status: 'PROPOSED',
    quote: null,
    milestones: [],
    createdAt: new Date().toISOString()
  };

  if (!['FACILITATOR', 'AUTHORIZED_AGENT', 'RESELLER_OPERATOR']
    .includes(assignment.contractingModel)) {
    throw new TypeError('Invalid contracting model.');
  }

  return {
    ...masterCase,
    assignments: [...masterCase.assignments, assignment],
    updatedAt: new Date().toISOString()
  };
}

export function transitionCase(masterCase, nextStatus) {
  if (!MASTER_STATUSES.includes(nextStatus)) {
    throw new TypeError('Unknown case status.');
  }

  const permitted = TRANSITIONS[masterCase.status] ?? [];

  if (!permitted.includes(nextStatus)) {
    throw new Error(
      `Invalid case transition: ${masterCase.status} -> ${nextStatus}`
    );
  }

  return {
    ...masterCase,
    status: nextStatus,
    updatedAt: new Date().toISOString()
  };
}
