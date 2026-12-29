export const ASSIGNMENT_STATUSES = Object.freeze([
  'PROPOSED',
  'ACCEPTED',
  'DECLINED',
  'SCHEDULED',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
  'DISPUTED',
]);

const TRANSITIONS = Object.freeze({
  PROPOSED: ['ACCEPTED', 'DECLINED', 'CANCELLED'],
  ACCEPTED: ['SCHEDULED', 'CANCELLED', 'DISPUTED'],
  DECLINED: [],
  SCHEDULED: ['IN_PROGRESS', 'CANCELLED', 'DISPUTED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED', 'DISPUTED'],
  COMPLETED: ['DISPUTED'],
  CANCELLED: [],
  DISPUTED: [],
});

function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

export function getAssignmentTransitions(status) {
  if (!ASSIGNMENT_STATUSES.includes(status)) {
    fail('Unknown assignment status.');
  }
  return [...TRANSITIONS[status]];
}

export function transitionAssignment(assignment, input) {
  if (!assignment || typeof assignment !== 'object') {
    fail('Assignment is required.');
  }

  if (!input || typeof input !== 'object') {
    fail('Transition details are required.');
  }

  const {
    actorId,
    actorRole,
    nextStatus,
    expectedVersion,
    reason = '',
  } = input;

  if (!actorId || !actorRole || !nextStatus) {
    fail('Actor identity, role and target status are required.');
  }

  if (!ASSIGNMENT_STATUSES.includes(assignment.status)) {
    fail('Stored assignment status is invalid.', 409);
  }

  if (!Number.isInteger(assignment.version) || assignment.version < 1) {
    fail('Assignment version is invalid.', 409);
  }

  if (expectedVersion !== assignment.version) {
    fail('Assignment was changed by another operation. Refresh and retry.', 409);
  }

  const role = String(actorRole).toLowerCase();
  const isProvider = role === 'worker' || role === 'business';
  const isCustomer = role === 'customer';
  const isAdmin = role === 'admin';

  const providerOwns = isProvider &&
    String(assignment.providerId) === String(actorId);

  const customerOwns = isCustomer &&
    String(assignment.customerId) === String(actorId);

  if (!isAdmin && !providerOwns && !customerOwns) {
    fail('You are not authorized to change this assignment.', 403);
  }

  if (!TRANSITIONS[assignment.status].includes(nextStatus)) {
    fail(`Transition ${assignment.status} -> ${nextStatus} is not allowed.`, 409);
  }

  if (assignment.status === 'PROPOSED' &&
      ['ACCEPTED', 'DECLINED'].includes(nextStatus) &&
      !providerOwns && !isAdmin) {
    fail('Only the assigned provider or an administrator can respond to a proposal.', 403);
  }

  if (nextStatus === 'SCHEDULED' && !isAdmin) {
    fail('Only an administrator can confirm scheduling.', 403);
  }

  if (nextStatus === 'IN_PROGRESS' && !providerOwns && !isAdmin) {
    fail('Only the assigned provider can start the assignment.', 403);
  }

  if (nextStatus === 'COMPLETED' && !providerOwns && !isAdmin) {
    fail('Only the assigned provider or an administrator can complete the assignment.', 403);
  }

  if (nextStatus === 'DISPUTED' && !customerOwns && !isAdmin) {
    fail('Only the customer or an administrator can raise a dispute.', 403);
  }

  if (nextStatus === 'CANCELLED' && !isAdmin) {
    fail('Cancellation requires administrator authorization in this initial lifecycle.', 403);
  }

  if (nextStatus === 'DECLINED' && !providerOwns && !isAdmin) {
    fail('Only the assigned provider or an administrator can decline.', 403);
  }

  const cleanReason = String(reason).trim();

  if (['DECLINED', 'CANCELLED', 'DISPUTED'].includes(nextStatus) &&
      cleanReason.length < 3) {
    fail('A reason is required for this transition.');
  }

  if (cleanReason.length > 2000) {
    fail('Transition reason is too long.');
  }

  const timestamp = new Date().toISOString();

  return {
    ...assignment,
    status: nextStatus,
    version: assignment.version + 1,
    updatedAt: timestamp,
    lastTransition: {
      from: assignment.status,
      to: nextStatus,
      actorId: String(actorId),
      actorRole: role,
      reason: cleanReason || null,
      timestamp,
    },
  };
}
