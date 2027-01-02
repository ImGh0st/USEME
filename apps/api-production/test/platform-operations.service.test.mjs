import test from 'node:test';
import assert from 'node:assert/strict';
import { PlatformOperationsService } from '../dist/platform-operations/platform-operations.service.js';

const USER_ID = '2b6d0f65-18f2-46a8-8e7c-98c7ce2e78aa';
const BOOKING_ID = '4d0c414d-a4b8-4f1e-9b47-a7b243d19b2a';
const PARTNER_ID = 'b6c9b3db-885e-4b77-9b49-3f9c5a73d0d1';
const CASE_ID = '1b0c0f3e-3a4a-4f1f-8cb1-9dc18d0db7ab';
const PRIVACY_ID = '8d5a1a74-4b3e-4cb4-9a59-0e4a2f3d884a';
const KEY = 'ci-only-strong-test-encryption-key-2027';
const previousKey = process.env.SENSITIVE_DATA_KEY;

async function withKey(callback) {
  process.env.SENSITIVE_DATA_KEY = KEY;
  try { return await callback(); }
  finally {
    if (previousKey === undefined) delete process.env.SENSITIVE_DATA_KEY;
    else process.env.SENSITIVE_DATA_KEY = previousKey;
  }
}

function tx(overrides = {}) {
  const auditUser = [];
  const auditAdmin = [];
  return {
    auditUser,
    auditAdmin,
    $transaction: async (callback) => callback({
      universalAuditEvent: { create: async ({ data }) => { auditUser.push(data); return data; } },
      adminAuditLog: { create: async ({ data }) => { auditAdmin.push(data); return data; } },
      ...overrides
    })
  };
}

test('partner application requires business capability', async () => {
  const service = new PlatformOperationsService({ userRole: { findUnique: async () => null } });
  await assert.rejects(
    service.applyPartner(USER_ID, { partnerType: 'WORKSHOP', displayName: 'Trusted Workshop', divisions: ['AUTOMOTIVE'] }),
    (error) => error.getStatus?.() === 403
  );
});

test('partner application creates one partner, selected divisions and an audit event atomically', async () => {
  let createdPartner;
  let createdServices;
  const prisma = {
    userRole: { findUnique: async () => ({ role: 'business' }) },
    $transaction: async (callback) => callback({
      platformPartner: {
        findUnique: async () => null,
        create: async ({ data }) => {
          createdPartner = data;
          return {
            id: PARTNER_ID, applicantUserId: USER_ID, partnerType: data.partnerType,
            displayName: data.displayName, registrationType: data.registrationType,
            regionCode: data.regionCode, description: data.description, status: 'PENDING_REVIEW',
            authorizationConfirmed: false, reviewNote: '', createdAt: new Date(), updatedAt: new Date()
          };
        }
      },
      platformPartnerService: {
        createMany: async ({ data }) => { createdServices = data; return { count: data.length }; }
      },
      universalAuditEvent: { create: async () => ({}) }
    })
  };
  const result = await new PlatformOperationsService(prisma).applyPartner(USER_ID, {
    partnerType: 'WORKSHOP', displayName: 'Trusted Workshop', regionCode: 'IN',
    divisions: ['AUTOMOTIVE','HOME_SERVICES']
  });
  assert.equal(createdPartner.applicantUserId, USER_ID);
  assert.equal(createdServices.length, 2);
  assert.deepEqual(result.divisions.sort(), ['AUTOMOTIVE','HOME_SERVICES']);
});

test('partner cannot be activated before verification and explicit authorization', async () => {
  const database = tx({
    platformPartner: {
      findUnique: async () => ({ id: PARTNER_ID, status: 'PENDING_REVIEW' }),
      update: async () => { throw new Error('must not activate'); }
    }
  });
  const service = new PlatformOperationsService(database);
  await assert.rejects(
    service.adminReviewPartner(USER_ID, PARTNER_ID, {
      status: 'ACTIVE', authorizationConfirmed: true,
      reviewNote: 'Partner must satisfy all service checks before any activation.'
    }),
    (error) => error.getStatus?.() === 409
  );
});

test('verification rejects raw document URLs instead of treating them as evidence', async () => {
  const service = new PlatformOperationsService({});
  await assert.rejects(
    service.requestVerification(USER_ID, {
      subjectType: 'USER', verificationType: 'IDENTITY',
      evidenceReference: 'https://example.test/id-document.pdf'
    }),
    (error) => error.getStatus?.() === 400
  );
});

test('verification cannot be marked verified without explicit evidence review', async () => {
  const database = tx({
    verificationCase: {
      findUnique: async () => ({ id: CASE_ID, evidenceReference: 'vault://users/private/evidence-reference' }),
      update: async () => { throw new Error('must not mark verified'); }
    }
  });
  await assert.rejects(
    new PlatformOperationsService(database).adminReviewVerification(USER_ID, CASE_ID, {
      status: 'VERIFIED',
      reviewNote: 'The evidence was not actually checked by the reviewer.',
      evidenceChecked: false
    }),
    (error) => error.getStatus?.() === 409
  );
});

test('support case stores encrypted descriptions and audits only metadata', async () => withKey(async () => {
  const plaintext = 'The support case includes a private address and incident narrative.';
  let persisted;
  const database = {
    $transaction: async (callback) => callback({
      supportCase: {
        create: async ({ data }) => {
          persisted = data;
          return {
            id: CASE_ID, requesterUserId: USER_ID, bookingId: null, divisionCode: 'GENERAL',
            caseType: 'GENERAL_QUESTION', subject: 'Private support', priority: 'NORMAL',
            status: 'OPEN', createdAt: new Date()
          };
        }
      },
      universalAuditEvent: { create: async ({ data }) => {
        assert.equal(JSON.stringify(data.eventJson).includes(plaintext), false);
        return {};
      } }
    })
  };
  const created = await new PlatformOperationsService(database).createSupportCase(USER_ID, {
    subject: 'Private support', description: plaintext
  });
  assert.notEqual(persisted.descriptionEncrypted, plaintext);
  assert.match(persisted.descriptionEncrypted, /^enc:v1:/);
  assert.equal(created.description, plaintext);
}));

test('support case cannot be opened against another user booking', async () => {
  const service = new PlatformOperationsService({ booking: { findFirst: async () => null } });
  await assert.rejects(
    service.createSupportCase(USER_ID, {
      bookingId: BOOKING_ID, subject: 'Booking issue', description: 'I need help with this booking.'
    }),
    (error) => error.getStatus?.() === 403
  );
});

test('safety reports encrypt sensitive details and do not claim emergency services were contacted', async () => withKey(async () => {
  let persisted;
  const database = {
    $transaction: async (callback) => callback({
      safetyIncident: {
        create: async ({ data }) => {
          persisted = data;
          return {
            id: CASE_ID, incidentType: data.incidentType, severity: data.severity,
            occurredAt: data.occurredAt, status: 'REPORTED',
            immediateAssistanceRequested: data.immediateAssistanceRequested, createdAt: new Date()
          };
        }
      },
      universalAuditEvent: { create: async () => ({}) }
    })
  };
  const result = await new PlatformOperationsService(database).createSafetyIncident(USER_ID, {
    incidentType: 'UNSAFE_WORK', severity: 'HIGH',
    details: 'Private description of an unsafe work incident.',
    location: 'Private location', immediateAssistanceRequested: true
  });
  assert.notEqual(persisted.detailsEncrypted, 'Private description of an unsafe work incident.');
  assert.match(persisted.locationEncrypted, /^enc:v1:/);
  assert.equal(result.immediateAssistanceRequested, true);
  assert.equal(result.emergencyServicesContacted, false);
}));

test('safety case cannot claim emergency-services referral while no dispatch integration exists', async () => {
  const service = new PlatformOperationsService({});
  await assert.rejects(
    service.adminUpdateSafetyIncident(USER_ID, CASE_ID, {
      status: 'REFERRED_TO_EMERGENCY_SERVICES',
      note: 'No external emergency referral integration is active in this deployment.'
    }),
    (error) => error.getStatus?.() === 400
  );
});

test('privacy deletion cannot be marked fulfilled without an erasure job', async () => {
  const database = tx({
    privacyRequest: {
      findUnique: async () => ({ id: PRIVACY_ID, requestType: 'ACCOUNT_DELETION' }),
      update: async () => { throw new Error('must not mark fulfilled'); }
    }
  });
  await assert.rejects(
    new PlatformOperationsService(database).adminReviewPrivacyRequest(USER_ID, PRIVACY_ID, {
      status: 'FULFILLED',
      resolutionNote: 'A deletion job has not been configured in this deployment.'
    }),
    (error) => error.getStatus?.() === 409
  );
});

test('privacy export serializes integer minor amounts and excludes sensitive external data', async () => {
  const service = new PlatformOperationsService({
    user: { findUnique: async () => ({ id: USER_ID, email: 'owner@example.test', displayName: 'Owner' }) },
    userRole: { findMany: async () => [{ role: 'customer' }] },
    booking: { findMany: async () => [{ id: BOOKING_ID, agreedAmountMinor: 1299n, currency: 'INR' }] },
    privacyConsentEvent: { findMany: async () => [] },
    privacyRequest: { findMany: async () => [] }
  });
  const result = await service.getPrivacyExport(USER_ID);
  assert.equal(result.bookings[0].agreedAmountMinor, '1299');
  assert.ok(result.excluded.includes('Payment credentials'));
});
