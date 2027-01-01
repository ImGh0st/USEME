import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../apps/api/server.mjs';
import { createHmac } from 'node:crypto';
import { createWebhookCallBridge } from '../apps/api/src/modules/calls/service.mjs';

const tempRoots = [];
function setup(t, overrides = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'useme-test-'));
  tempRoots.push(root);
  const app = createApp({ dbPath: path.join(root, 'test.sqlite'), uploadDir: path.join(root, 'private-uploads'), nodeEnv: 'test', cookieSecure: false, sessionDays: 2, ...overrides });
  t.after(async () => {
    await new Promise((resolve) => app.server.close(resolve));
    app.db.close();
    rmSync(root, { recursive: true, force: true });
  });
  return new Promise((resolve) => app.server.listen(0, '127.0.0.1', () => {
    const address = app.server.address();
    resolve({ ...app, baseUrl: `http://127.0.0.1:${address.port}` });
  }));
}
function client(baseUrl) {
  let cookie = '';
  return {
    async request(pathname, { method = 'GET', body, status, headers = {} } = {}) {
      const requestHeaders = { ...headers };
      if (cookie) requestHeaders.Cookie = cookie;
      if (method !== 'GET') requestHeaders['X-USEME-Client'] = 'web';
      if (body !== undefined) requestHeaders['Content-Type'] = 'application/json';
      const response = await fetch(baseUrl + pathname, { method, headers: requestHeaders, body: body === undefined ? undefined : JSON.stringify(body) });
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      const payload = await response.json().catch(() => ({}));
      if (status !== undefined) assert.equal(response.status, status, JSON.stringify(payload));
      return { response, payload };
    },
    async raw(pathname, { method = 'GET', body, headers = {}, status } = {}) {
      const requestHeaders = { ...headers };
      if (cookie) requestHeaders.Cookie = cookie;
      if (method !== 'GET') requestHeaders['X-USEME-Client'] = 'web';
      const response = await fetch(baseUrl + pathname, { method, headers: requestHeaders, body });
      const payload = await response.json().catch(() => ({}));
      if (status !== undefined) assert.equal(response.status, status, JSON.stringify(payload));
      return { response, payload };
    },
    get cookie() { return cookie; },
    set cookie(value) { cookie = value; },
  };
}

 test('complete customer → worker quotation → customer selection → worker progress workflow', async (t) => {
  const app = await setup(t, { bootstrapAdminEmail: 'ops@example.test', bootstrapAdminPassword: 'VeryStrongOpsPassword!2026' });
  const customer = client(app.baseUrl);
  const worker = client(app.baseUrl);
  const outsider = client(app.baseUrl);

  const createdCustomer = await customer.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'customer@example.test', displayName: 'Customer One', password: 'SafePassword!234', role: 'customer',
  } });
  assert.deepEqual(createdCustomer.payload.user.roles, ['customer']);

  const categories = await customer.request('/api/marketplace/categories');
  const home = categories.payload.categories.find((category) => category.slug === 'handyman-service');
  assert.ok(home, 'home services category seeded');

  const bookingResponse = await customer.request('/api/bookings', { method: 'POST', status: 201, body: {
    categoryId: home.id, title: 'Kitchen tap leaking', description: 'Water is dripping under the sink.',
    serviceAddress: 'Benz Circle, Vijayawada', urgency: 'NORMAL',
  } });
  const bookingId = bookingResponse.payload.booking.id;
  assert.equal(bookingResponse.payload.booking.status, 'REQUESTED');

  const createdWorker = await worker.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'worker@example.test', displayName: 'Skilled Worker', password: 'AnotherSafe!234', role: 'worker',
  } });
  assert.ok(createdWorker.payload.user.roles.includes('customer'));
  assert.ok(createdWorker.payload.user.roles.includes('worker'));
  await worker.request('/api/worker/profile', { method: 'PUT', status: 200, body: {
    headline: 'Experienced plumber', bio: 'Practical home plumbing experience.', experienceYears: 4, categoryIds: [home.id],
  } });
  const opportunities = await worker.request('/api/worker/opportunities');
  assert.equal(opportunities.payload.opportunities.length, 1);
  assert.equal(opportunities.payload.opportunities[0].id, bookingId);

  const offer = await worker.request(`/api/bookings/${bookingId}/offers`, { method: 'POST', status: 201, body: {
    lineItems: [{ itemType: 'LABOUR', description: 'Repair labour', amountPaise: 65000 }, { itemType: 'PARTS', description: 'Tap cartridge and seal', amountPaise: 20000 }], estimatedMinutes: 90, message: 'Can inspect and repair the tap.',
  } });
  assert.equal(offer.payload.offer.amountPaise, 85000);
  assert.equal(offer.payload.offer.lineItems.length, 2);
  assert.equal(offer.payload.offer.lineItems.reduce((sum, line) => sum + line.amountPaise, 0), 85000, 'quotation total is calculated from itemised lines');
  const customerDetails = await customer.request(`/api/bookings/${bookingId}`);
  assert.equal(customerDetails.payload.booking.offers.length, 1);
  assert.equal(customerDetails.payload.booking.status, 'OFFERS_RECEIVED');
  const workerBeforeAssignment = await worker.request(`/api/bookings/${bookingId}`);
  assert.equal(workerBeforeAssignment.payload.booking.serviceAddress, 'Exact location shared after provider assignment.');
  assert.equal(workerBeforeAssignment.payload.booking.customerName, 'Customer');
  assert.equal(workerBeforeAssignment.payload.booking.offers.length, 1, 'workers cannot inspect competing quotations');
  const workerActivity = await worker.request('/api/bookings');
  assert.equal(workerActivity.payload.bookings[0].serviceAddress, 'Exact location shared after provider assignment.');

  const outsiderRegistration = await outsider.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'outsider@example.test', displayName: 'Other Person', password: 'OtherSafePassword!234', role: 'customer',
  } });
  assert.ok(outsiderRegistration.payload.user.id);
  const forbidden = await outsider.request(`/api/bookings/${bookingId}`);
  assert.equal(forbidden.response.status, 403, 'unrelated accounts cannot read private booking data');

  const selected = await customer.request(`/api/bookings/${bookingId}/select-offer`, { method: 'POST', status: 200, body: { offerId: offer.payload.offer.id } });
  assert.equal(selected.payload.booking.status, 'CONFIRMED');
  assert.equal(selected.payload.booking.workerUserId, createdWorker.payload.user.id);
  assert.equal(selected.payload.booking.agreedAmountPaise, 85000);
  const workerAfterAssignment = await worker.request(`/api/bookings/${bookingId}`);
  assert.equal(workerAfterAssignment.payload.booking.serviceAddress, 'Benz Circle, Vijayawada');
  assert.equal(workerAfterAssignment.payload.booking.customerName, 'Customer One');

  const wrongActor = await customer.request(`/api/bookings/${bookingId}/status`, { method: 'POST', body: { status: 'EN_ROUTE' } });
  assert.equal(wrongActor.response.status, 403, 'customer cannot impersonate provider progress');
  const enRoute = await worker.request(`/api/bookings/${bookingId}/status`, { method: 'POST', status: 200, body: { status: 'EN_ROUTE' } });
  assert.equal(enRoute.payload.booking.status, 'EN_ROUTE');
  const arrived = await worker.request(`/api/bookings/${bookingId}/status`, { method: 'POST', status: 200, body: { status: 'ARRIVED' } });
  assert.equal(arrived.payload.booking.status, 'ARRIVED');
  const inspection = await worker.request(`/api/bookings/${bookingId}/status`, { method: 'POST', status: 200, body: { status: 'INSPECTION' } });
  assert.equal(inspection.payload.booking.status, 'INSPECTION');

  const proposedWork = await worker.request(`/api/bookings/${bookingId}/change-requests`, { method: 'POST', status: 201, body: {
    description: 'Replace the damaged flexible water supply hose.', additionalAmountPaise: 50000,
  } });
  assert.equal(proposedWork.payload.changeRequest.status, 'PENDING');
  const awaitingApproval = await customer.request(`/api/bookings/${bookingId}`);
  assert.equal(awaitingApproval.payload.booking.status, 'AWAITING_APPROVAL');
  assert.equal(awaitingApproval.payload.booking.changeRequests[0].additionalAmountPaise, 50000);

  const workerCannotApprove = await worker.request(`/api/bookings/${bookingId}/change-requests/${proposedWork.payload.changeRequest.id}/respond`, {
    method: 'POST', body: { decision: 'APPROVE' },
  });
  assert.equal(workerCannotApprove.response.status, 403, 'worker cannot approve their own additional charge');
  const workerCannotSilentlyResume = await worker.request(`/api/bookings/${bookingId}/status`, {
    method: 'POST', body: { status: 'IN_PROGRESS' },
  });
  assert.equal(workerCannotSilentlyResume.response.status, 409, 'work cannot resume before explicit customer approval');

  const approved = await customer.request(`/api/bookings/${bookingId}/change-requests/${proposedWork.payload.changeRequest.id}/respond`, {
    method: 'POST', status: 200, body: { decision: 'APPROVE' },
  });
  assert.equal(approved.payload.booking.status, 'IN_PROGRESS');
  assert.equal(approved.payload.booking.agreedAmountPaise, 135000, 'approved additional cost is included in the agreed total');
  const completed = await worker.request(`/api/bookings/${bookingId}/status`, { method: 'POST', status: 200, body: { status: 'COMPLETED' } });
  assert.equal(completed.payload.booking.status, 'COMPLETED');

  const customerReview = await customer.request(`/api/bookings/${bookingId}/reviews`, { method: 'POST', status: 201, body: {
    overallRating: 5, comment: 'Clear communication and careful workmanship.',
  } });
  assert.equal(customerReview.payload.review.overallRating, 5);
  const workerReview = await worker.request(`/api/bookings/${bookingId}/reviews`, { method: 'POST', status: 201, body: {
    overallRating: 4, comment: 'The customer explained the issue and cooperated.',
  } });
  assert.equal(workerReview.payload.review.overallRating, 4);
  const duplicateReview = await customer.request(`/api/bookings/${bookingId}/reviews`, { method: 'POST', body: {
    overallRating: 5, comment: 'Duplicate should not be accepted.',
  } });
  assert.equal(duplicateReview.response.status, 409, 'one review per participant per booking');
  const workerProfile = await customer.request(`/api/providers?categoryId=${home.id}`);
  const ratedWorker = workerProfile.payload.providers.find((provider) => provider.id === createdWorker.payload.user.id);
  assert.equal(ratedWorker.reviewCount, 1);
  assert.equal(ratedWorker.averageRating, 5);

  const admin = client(app.baseUrl);
  await admin.request('/api/auth/login', { method: 'POST', status: 200, body: {
    email: 'ops@example.test', password: 'VeryStrongOpsPassword!2026',
  } });
  const moderationQueue = await admin.request('/api/admin/reviews');
  assert.equal(moderationQueue.payload.reviews.length, 2);
  await admin.request(`/api/admin/reviews/${customerReview.payload.review.id}`, {
    method: 'PATCH', status: 200, body: { status: 'HIDDEN' },
  });
  const ratingsAfterModeration = await customer.request(`/api/providers?categoryId=${home.id}`);
  const providerAfterModeration = ratingsAfterModeration.payload.providers.find((provider) => provider.id === createdWorker.payload.user.id);
  assert.equal(providerAfterModeration.reviewCount, 0, 'hidden reviews are excluded from public provider aggregates');

  const secondBooking = await customer.request('/api/bookings', { method: 'POST', status: 201, body: {
    categoryId: home.id, title: 'Bedroom door hinge repair', description: 'Door is sagging and hinge screws are loose.',
    serviceAddress: 'Governor Peta, Vijayawada', urgency: 'NORMAL',
  } });
  const secondOffer = await worker.request(`/api/bookings/${secondBooking.payload.booking.id}/offers`, { method: 'POST', status: 201, body: {
    lineItems: [{ itemType: 'LABOUR', description: 'Hinge adjustment and labour', amountPaise: 45000 }], estimatedMinutes: 60, message: 'I can tighten and realign the hinge.',
  } });
  const secondId = secondBooking.payload.booking.id;
  await customer.request(`/api/bookings/${secondId}/select-offer`, { method: 'POST', status: 200, body: { offerId: secondOffer.payload.offer.id } });
  await worker.request(`/api/bookings/${secondId}/status`, { method: 'POST', status: 200, body: { status: 'EN_ROUTE' } });
  await worker.request(`/api/bookings/${secondId}/status`, { method: 'POST', status: 200, body: { status: 'ARRIVED' } });
  const secondChange = await worker.request(`/api/bookings/${secondId}/change-requests`, { method: 'POST', status: 201, body: {
    description: 'Replace the cracked hinge plate.', additionalAmountPaise: 25000,
  } });
  const rejected = await customer.request(`/api/bookings/${secondId}/change-requests/${secondChange.payload.changeRequest.id}/respond`, {
    method: 'POST', status: 200, body: { decision: 'REJECT' },
  });
  assert.equal(rejected.payload.booking.status, 'ARRIVED');
  assert.equal(rejected.payload.booking.agreedAmountPaise, 45000, 'rejected work does not change the agreed price');
});

test('one identity can add worker capability without creating another user', async (t) => {
  const app = await setup(t);
  const account = client(app.baseUrl);
  const registered = await account.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'dual@example.test', displayName: 'Dual Role', password: 'LongEnoughPassword!55', role: 'customer',
  } });
  const userId = registered.payload.user.id;
  const added = await account.request('/api/me/roles', { method: 'POST', status: 200, body: { role: 'worker' } });
  assert.equal(added.payload.user.id, userId);
  assert.ok(added.payload.user.roles.includes('customer'));
  assert.ok(added.payload.user.roles.includes('worker'));
  const switched = await account.request('/api/me/active-role', { method: 'POST', status: 200, body: { role: 'worker' } });
  assert.equal(switched.payload.user.activeRole, 'worker');
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM users WHERE id = ?').get(userId).count, 1);
});

test('admin routes enforce role authorization and category changes are auditable', async (t) => {
  const app = await setup(t, { bootstrapAdminEmail: 'admin@example.test', bootstrapAdminPassword: 'VeryLongAdminPassword!2026' });
  const customer = client(app.baseUrl);
  await customer.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'plain@example.test', displayName: 'Plain User', password: 'LongEnoughPassword!55', role: 'customer',
  } });
  const denied = await customer.request('/api/admin/overview');
  assert.equal(denied.response.status, 403);

  const admin = client(app.baseUrl);
  await admin.request('/api/auth/login', { method: 'POST', status: 200, body: { email: 'admin@example.test', password: 'VeryLongAdminPassword!2026' } });
  const overview = await admin.request('/api/admin/overview');
  assert.equal(overview.response.status, 200);
  const category = await admin.request('/api/admin/categories', { method: 'POST', status: 201, body: { name: 'Specialist Repairs', icon: '⚙' } });
  assert.equal(category.payload.category.slug, 'specialist-repairs');
  const audits = app.db.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'CATEGORY_CREATED'").get();
  assert.equal(audits.count, 1);
  await admin.request(`/api/admin/categories/${category.payload.category.id}`, { method: 'PATCH', status: 200, body: { active: false } });
  const adminCategories = await admin.request('/api/admin/categories');
  assert.equal(adminCategories.payload.categories.find((item) => item.id === category.payload.category.id).active, 0);
  await admin.request(`/api/admin/categories/${category.payload.category.id}`, { method: 'PATCH', status: 200, body: { active: true } });
});

test('mutation requests require the same-origin application header', async (t) => {
  const app = await setup(t);
  const response = await fetch(app.baseUrl + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'bad@example.test', displayName: 'Bad Actor', password: 'LongEnoughPassword!55', role: 'customer' }) });
  assert.equal(response.status, 403);
});


test('sessions can be revoked and invalid booking inputs are rejected', async (t) => {
  const app = await setup(t);
  const account = client(app.baseUrl);
  await account.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'session@example.test', displayName: 'Session User', password: 'LongEnoughPassword!55', role: 'customer',
  } });
  const me = await account.request('/api/me');
  assert.equal(me.response.status, 200);
  const invalid = await account.request('/api/bookings', { method: 'POST', body: {
    categoryId: 'not-a-category', title: 'bad', serviceAddress: 'x',
  } });
  assert.equal(invalid.response.status, 400);
  await account.request('/api/auth/logout', { method: 'POST', status: 200, body: {} });
  const afterLogout = await account.request('/api/me');
  assert.equal(afterLogout.response.status, 401);
});


test('booking photos and short-video evidence is private and consent-scoped', async (t) => {
  const app = await setup(t);
  const customer = client(app.baseUrl);
  const worker = client(app.baseUrl);
  const outsider = client(app.baseUrl);
  await customer.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'evidence.customer@example.test', displayName: 'Evidence Customer', password: 'SafePassword!234', role: 'customer',
  } });
  const workerRegistration = await worker.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'evidence.worker@example.test', displayName: 'Evidence Worker', password: 'AnotherSafe!234', role: 'worker',
  } });
  await outsider.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'evidence.outsider@example.test', displayName: 'Evidence Outsider', password: 'OtherSafe!234', role: 'customer',
  } });
  const categories = await customer.request('/api/marketplace/categories');
  const category = categories.payload.categories.find((item) => item.slug === 'handyman-service');
  await worker.request('/api/worker/profile', { method: 'PUT', status: 200, body: {
    headline: 'Plumber', bio: 'Experienced practical worker.', experienceYears: 3, categoryIds: [category.id],
  } });
  const created = await customer.request('/api/bookings', { method: 'POST', status: 201, body: {
    categoryId: category.id, title: 'Water pipe leaking', description: 'Leak below the kitchen sink.',
    serviceAddress: 'Benz Circle, Vijayawada', urgency: 'NORMAL',
  } });
  const bookingId = created.payload.booking.id;
  const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02]);
  const upload = await customer.raw(`/api/bookings/${bookingId}/attachments?filename=leak-photo.jpg&shareWithProviders=true`, {
    method: 'POST', body: jpegBytes, headers: { 'Content-Type': 'image/jpeg' }, status: 201,
  });
  const attachmentId = upload.payload.attachment.id;
  assert.equal(upload.payload.attachment.mediaKind, 'IMAGE');
  assert.equal(upload.payload.attachment.scanStatus, 'BASIC_VALIDATED_UNSCANNED');
  const visibleToEligibleWorker = await worker.request(`/api/bookings/${bookingId}/attachments`);
  assert.equal(visibleToEligibleWorker.payload.attachments.length, 1, 'customer opted into sharing with matched providers');
  const workerDownload = await worker.raw(`/api/bookings/${bookingId}/attachments/${attachmentId}`);
  assert.equal(workerDownload.response.status, 200);
  const privateUpload = await customer.raw(`/api/bookings/${bookingId}/attachments?filename=private-note.jpg&shareWithProviders=false`, {
    method: 'POST', body: jpegBytes, headers: { 'Content-Type': 'image/jpeg' }, status: 201,
  });
  const beforeAssignment = await worker.request(`/api/bookings/${bookingId}/attachments`);
  assert.equal(beforeAssignment.payload.attachments.length, 1, 'an attachment without sharing consent is hidden before assignment');
  const outsiderDownload = await outsider.raw(`/api/bookings/${bookingId}/attachments/${attachmentId}`);
  assert.equal(outsiderDownload.response.status, 404, 'unrelated accounts cannot retrieve private media');
  const invalid = await customer.raw(`/api/bookings/${bookingId}/attachments?filename=not-really-a-jpg.jpg`, {
    method: 'POST', body: Buffer.from('not an image'), headers: { 'Content-Type': 'image/jpeg' },
  });
  assert.equal(invalid.response.status, 400, 'server validates file signatures rather than trusting the header');
  const customerBooking = await customer.request(`/api/bookings/${bookingId}`);
  assert.equal(customerBooking.payload.booking.attachments.length, 2);
  assert.equal(customerBooking.payload.booking.attachments[0].filename, 'leak-photo.jpg');
  const providerOffer = await worker.request(`/api/bookings/${bookingId}/offers`, { method: 'POST', status: 201, body: {
    lineItems: [{ itemType: 'INSPECTION', description: 'Inspection visit', amountPaise: 15000 }, { itemType: 'LABOUR', description: 'Initial labour', amountPaise: 35000 }], estimatedMinutes: 45, message: 'I can inspect the leak and quote any repair separately.',
  } });
  await customer.request(`/api/bookings/${bookingId}/select-offer`, { method: 'POST', status: 200, body: { offerId: providerOffer.payload.offer.id } });
  const assignedProviderCanView = await worker.request(`/api/bookings/${bookingId}/attachments`);
  assert.equal(assignedProviderCanView.payload.attachments.length, 2, 'the selected provider can view customer evidence after assignment even without early sharing consent');
  const privateDownload = await worker.raw(`/api/bookings/${bookingId}/attachments/${privateUpload.payload.attachment.id}`);
  assert.equal(privateDownload.response.status, 200);
  assert.equal(workerRegistration.payload.user.roles.includes('worker'), true);
});

function makeMp4Fixture(durationSeconds) {
  const mvhdPayload = Buffer.alloc(20);
  mvhdPayload[0] = 0;
  mvhdPayload.writeUInt32BE(1000, 12);
  mvhdPayload.writeUInt32BE(durationSeconds * 1000, 16);
  const mvhd = Buffer.concat([Buffer.alloc(4), Buffer.from('mvhd'), mvhdPayload]);
  mvhd.writeUInt32BE(mvhd.length, 0);
  const moov = Buffer.concat([Buffer.alloc(4), Buffer.from('moov'), mvhd]);
  moov.writeUInt32BE(moov.length, 0);
  const ftyp = Buffer.concat([Buffer.from([0,0,0,16]), Buffer.from('ftypisom'), Buffer.alloc(4)]);
  return Buffer.concat([ftyp, moov]);
}

test('short videos expose duration and support private byte-range playback; long clips are rejected', async (t) => {
  const app = await setup(t);
  const customer = client(app.baseUrl);
  await customer.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'video.customer@example.test', displayName: 'Video Customer', password: 'SafePassword!234', role: 'customer',
  } });
  const categories = await customer.request('/api/marketplace/categories');
  const category = categories.payload.categories.find((item) => item.slug === 'handyman-service');
  const booking = await customer.request('/api/bookings', { method: 'POST', status: 201, body: {
    categoryId: category.id, title: 'AC making noise', description: 'The indoor unit makes a rattling noise.', serviceAddress: 'Governor Peta, Vijayawada',
  } });
  const video = makeMp4Fixture(12);
  const uploaded = await customer.raw(`/api/bookings/${booking.payload.booking.id}/attachments?filename=ac-noise.mp4`, {
    method: 'POST', body: video, headers: { 'Content-Type': 'video/mp4' }, status: 201,
  });
  assert.equal(uploaded.payload.attachment.mediaKind, 'VIDEO');
  assert.equal(uploaded.payload.attachment.durationSeconds, 12);
  const ranged = await customer.raw(`/api/bookings/${booking.payload.booking.id}/attachments/${uploaded.payload.attachment.id}?view=1`, {
    headers: { Range: 'bytes=0-7' }, status: 206,
  });
  assert.equal(ranged.response.headers.get('accept-ranges'), 'bytes');
  assert.equal(ranged.response.headers.get('content-range'), `bytes 0-7/${video.length}`);
  assert.match(ranged.response.headers.get('content-disposition'), /^inline;/);
  assert.equal(ranged.response.headers.get('content-type'), 'video/mp4');
  const tooLong = await customer.raw(`/api/bookings/${booking.payload.booking.id}/attachments?filename=too-long.mp4`, {
    method: 'POST', body: makeMp4Fixture(46), headers: { 'Content-Type': 'video/mp4' },
  });
  assert.equal(tooLong.response.status, 400, 'videos longer than 45 seconds are rejected by parsing the MP4 duration');
});

test('USEME Private Connect verifies both phones, masks both directions and rejects replayed/out-of-order call states', async (t) => {
  const bridgedCalls = [];
  const provider = {
    providerName: 'test-telephony',
    isConfigured: () => true,
    async startPhoneVerification({ challengeId }) { return { providerReference: `OTP-${challengeId}` }; },
    async verifyPhoneCode({ code }) { return code === '123456'; },
    async startCall(call) {
      bridgedCalls.push(call);
      return { providerReference: `CALL-${call.sessionId}`, status: 'INITIATED' };
    },
    verifyWebhook(_rawBody, signature) { return signature === 'test-signature'; },
  };
  const app = await setup(t, { callProvider: provider });
  const customer = client(app.baseUrl);
  const worker = client(app.baseUrl);
  const outsider = client(app.baseUrl);
  const customerReg = await customer.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'masked.customer@example.test', displayName: 'Masked Customer', password: 'SafePassword!234', role: 'customer', phone: '+919876543210',
  } });
  assert.equal(Object.hasOwn(customerReg.payload.user, 'phone'), false, 'registration must not expose the original mobile number');
  const workerReg = await worker.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'masked.worker@example.test', displayName: 'Masked Worker', password: 'AnotherSafe!234', role: 'worker',
  } });
  await outsider.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'masked.outsider@example.test', displayName: 'Masked Outsider', password: 'OtherSafe!234', role: 'customer',
  } });

  async function verifyPhone(account, phone) {
    const started = await account.request('/api/me/phone-verification/start', { method: 'POST', status: 202, body: { phone } });
    assert.equal(started.payload.challenge.phoneHint, `•••• ${phone.slice(-4)}`);
    assert.equal(JSON.stringify(started.payload).includes(phone), false, 'verification response never returns the full phone number');
    const confirmed = await account.request('/api/me/phone-verification/confirm', { method: 'POST', status: 200, body: { challengeId: started.payload.challenge.challengeId, code: '123456' } });
    assert.equal(confirmed.payload.phone.verified, true);
  }
  const customerPhone = '+919876543210';
  const workerPhone = '+919123456789';
  await verifyPhone(customer, customerPhone);
  await verifyPhone(worker, workerPhone);
  const meResponse = await customer.request('/api/me');
  assert.equal(Object.hasOwn(meResponse.payload.user, 'phone'), false, 'the account API must never return the original mobile number');
  const loginResponse = await client(app.baseUrl).request('/api/auth/login', { method: 'POST', status: 200, body: { email: 'masked.customer@example.test', password: 'SafePassword!234' } });
  assert.equal(Object.hasOwn(loginResponse.payload.user, 'phone'), false, 'login responses must never return the original mobile number');

  const categories = await customer.request('/api/marketplace/categories');
  const category = categories.payload.categories.find((item) => item.slug === 'handyman-service');
  await worker.request('/api/worker/profile', { method: 'PUT', status: 200, body: {
    headline: 'Qualified AC technician', bio: 'Practical experience.', experienceYears: 5, categoryIds: [category.id],
  } });
  const booking = await customer.request('/api/bookings', { method: 'POST', status: 201, body: {
    categoryId: category.id, title: 'AC cooling problem', description: 'Air conditioner is running but not cooling.', serviceAddress: 'Benz Circle, Vijayawada',
  } });
  const offer = await worker.request(`/api/bookings/${booking.payload.booking.id}/offers`, { method: 'POST', status: 201, body: {
    lineItems: [{ itemType: 'INSPECTION', description: 'Inspection', amountPaise: 10000 }], estimatedMinMinutes: 40, estimatedMaxMinutes: 70, message: 'I can inspect this issue.',
  } });
  await customer.request(`/api/bookings/${booking.payload.booking.id}/select-offer`, { method: 'POST', status: 200, body: { offerId: offer.payload.offer.id } });
  const invalidRangeBooking = await customer.request('/api/bookings', { method: 'POST', status: 201, body: {
    categoryId: category.id, title: 'Bathroom exhaust fan issue', description: 'Fan makes a grinding sound.', serviceAddress: 'Benz Circle, Vijayawada',
  } });
  const invalidRange = await worker.request(`/api/bookings/${invalidRangeBooking.payload.booking.id}/offers`, { method: 'POST', body: {
    lineItems: [{ itemType: 'LABOUR', description: 'Fan inspection', amountPaise: 10000 }], estimatedMinMinutes: 90, estimatedMaxMinutes: 45,
  } });
  assert.equal(invalidRange.response.status, 400, 'invalid worker time ranges are rejected');

  const call = await customer.request(`/api/bookings/${booking.payload.booking.id}/calls`, { method: 'POST', status: 202, body: {} });
  assert.equal(call.payload.call.privacy, 'PERSONAL_NUMBERS_HIDDEN');
  assert.equal(call.payload.call.status, 'INITIATED');
  assert.equal(JSON.stringify(call.payload).includes(customerPhone), false);
  assert.equal(JSON.stringify(call.payload).includes(workerPhone), false);
  assert.equal(bridgedCalls.length, 1);
  assert.equal(bridgedCalls[0].fromE164, customerPhone, 'only the server-side bridge receives the initiator mobile');
  assert.equal(bridgedCalls[0].toE164, workerPhone, 'only the server-side bridge receives the recipient mobile');

  const bookingRead = await customer.request(`/api/bookings/${booking.payload.booking.id}`);
  assert.equal(bookingRead.payload.booking.offers[0].estimatedMinMinutes, 40);
  assert.equal(bookingRead.payload.booking.offers[0].estimatedMaxMinutes, 70);
  const serializedBooking = JSON.stringify(bookingRead.payload);
  assert.equal(serializedBooking.includes(customerPhone), false);
  assert.equal(serializedBooking.includes(workerPhone), false);
  const outsiderCall = await outsider.request(`/api/bookings/${booking.payload.booking.id}/calls`, { method: 'POST', body: {} });
  assert.equal(outsiderCall.response.status, 403);
  const reverseCall = await worker.request(`/api/bookings/${booking.payload.booking.id}/calls`, { method: 'POST', body: {} });
  assert.equal(reverseCall.response.status, 409, 'the same booking pair cannot open a second call in the reverse direction');

  const dbCall = app.db.prepare('SELECT * FROM booking_call_sessions WHERE id = ?').get(call.payload.call.sessionId);
  assert.equal(dbCall.provider_reference, `CALL-${call.payload.call.sessionId}`);
  assert.equal(Object.hasOwn(dbCall, 'from_phone'), false);
  assert.equal(Object.hasOwn(dbCall, 'to_phone'), false);
  const audit = app.db.prepare("SELECT metadata_json FROM audit_logs WHERE action = 'MASKED_CALL_REQUESTED'").get();
  assert.equal(audit.metadata_json.includes(customerPhone), false);
  assert.equal(audit.metadata_json.includes(workerPhone), false);

  const connectedEvent = { eventId: 'evt-connected-0001', occurredAt: new Date().toISOString(), providerReference: dbCall.provider_reference, status: 'CONNECTED' };
  const connectedBody = Buffer.from(JSON.stringify(connectedEvent));
  const badWebhook = await fetch(`${app.baseUrl}/api/webhooks/telephony`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-USEME-Signature': 'bad' }, body: connectedBody });
  assert.equal(badWebhook.status, 401, 'unsigned callbacks are rejected');
  const goodWebhook = await fetch(`${app.baseUrl}/api/webhooks/telephony`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-USEME-Signature': 'test-signature' }, body: connectedBody });
  assert.equal(goodWebhook.status, 200);
  assert.equal(app.db.prepare('SELECT status FROM booking_call_sessions WHERE id = ?').get(call.payload.call.sessionId).status, 'CONNECTED');
  const outOfOrderBody = Buffer.from(JSON.stringify({ eventId: 'evt-ringing-0002', occurredAt: new Date().toISOString(), providerReference: dbCall.provider_reference, status: 'RINGING' }));
  const outOfOrder = await fetch(`${app.baseUrl}/api/webhooks/telephony`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-USEME-Signature': 'test-signature' }, body: outOfOrderBody });
  assert.equal(outOfOrder.status, 409, 'an out-of-order status cannot regress a connected call to ringing');
  const completedEvent = { eventId: 'evt-completed-0003', occurredAt: new Date().toISOString(), providerReference: dbCall.provider_reference, status: 'COMPLETED' };
  const completedBody = Buffer.from(JSON.stringify(completedEvent));
  const completedWebhook = await fetch(`${app.baseUrl}/api/webhooks/telephony`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-USEME-Signature': 'test-signature' }, body: completedBody });
  assert.equal(completedWebhook.status, 200);
  const replay = await fetch(`${app.baseUrl}/api/webhooks/telephony`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-USEME-Signature': 'test-signature' }, body: completedBody });
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).duplicateOrTerminal, true, 'replayed provider event IDs are idempotently ignored');
});


test('telephony adapter only accepts HTTPS and signs outbound bridge requests', async () => {
  const secret = 'useme-test-secret-with-more-than-thirty-two-random-characters';
  let captured;
  const provider = createWebhookCallBridge({
    callBridgeProvider: 'test-bridge',
    callBridgeAdapterUrl: 'https://private-telephony.example/api/events',
    callBridgeSecret: secret,
  }, async (url, options) => {
    captured = { url: String(url), options };
    return new Response(JSON.stringify({ accepted: true, providerReference: 'provider-ref-001', status: 'RINGING' }), { status: 202 });
  });
  const result = await provider.startCall({
    sessionId: 'session-uuid', bookingId: 'booking-uuid', fromE164: '+919876543210', toE164: '+919123456789', expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });
  assert.equal(result.providerReference, 'provider-ref-001');
  assert.equal(result.status, 'RINGING');
  assert.equal(captured.url, 'https://private-telephony.example/api/events');
  assert.equal(captured.options.redirect, 'error');
  const signature = createHmac('sha256', secret).update(captured.options.body).digest('hex');
  assert.equal(captured.options.headers['x-useme-signature'], `sha256=${signature}`);
  assert.equal(provider.verifyWebhook(Buffer.from(captured.options.body), `sha256=${signature}`), true);
  assert.equal(provider.verifyWebhook(Buffer.from(captured.options.body), 'sha256=' + '0'.repeat(64)), false);
  assert.throws(() => createWebhookCallBridge({ callBridgeAdapterUrl: 'http://unsafe.example', callBridgeSecret: secret }));
});

test('Worker Protection records consent and incidents securely without implying active insurance or insurer claim filing', async (t) => {
  const app = await setup(t, { bootstrapAdminEmail: 'ops-protection@example.test', bootstrapAdminPassword: 'VeryStrongOpsPassword!2026' });
  const worker = client(app.baseUrl);
  const admin = client(app.baseUrl);
  await worker.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'protection.worker@example.test', displayName: 'Protected Worker', password: 'SafePassword!234', role: 'worker',
  } });
  const options = await worker.request('/api/worker-protection/options');
  assert.equal(options.payload.options.every((item) => item.coverageActive === false), true, 'options must never imply a policy is already active');
  const noConsent = await worker.request('/api/worker-protection/interests', { method: 'POST', body: { productCode: 'WORK_ACCIDENT', consent: false } });
  assert.equal(noConsent.response.status, 400);
  const interest = await worker.request('/api/worker-protection/interests', { method: 'POST', status: 202, body: { productCode: 'WORK_ACCIDENT', consent: true } });
  assert.equal(interest.payload.interest.status, 'WAITLISTED_PARTNER_REQUIRED');
  assert.equal(interest.payload.interest.coverageActive, false);
  assert.match(interest.payload.interest.message, /No policy has been issued/);

  const incidentDescription = 'I slipped while carrying equipment and injured my wrist. Please contact me.';
  const incidentLocation = 'Near Benz Circle, Vijayawada';
  const incident = await worker.request('/api/worker-protection/incidents', { method: 'POST', status: 201, body: {
    incidentType: 'WORK_INJURY', occurredAt: new Date().toISOString(), description: incidentDescription,
    locationText: incidentLocation, assistanceRequired: true,
  } });
  const rawIncident = app.db.prepare('SELECT description,location_text FROM worker_incidents WHERE id=?').get(incident.payload.incident.id);
  assert.match(rawIncident.description, /^enc:v1:/, 'incident description is encrypted at rest');
  assert.match(rawIncident.location_text, /^enc:v1:/, 'incident location is encrypted at rest');
  assert.equal(rawIncident.description.includes('slipped'), false);
  assert.equal(rawIncident.location_text.includes('Benz Circle'), false);
  const records = await worker.request('/api/worker-protection/me');
  assert.equal(records.payload.incidents[0].description, incidentDescription, 'only the authorized worker view decrypts their narrative');
  assert.equal(records.payload.incidents[0].locationText, incidentLocation);
  const help = await worker.request(`/api/worker-protection/incidents/${incident.payload.incident.id}/claim-help`, { method: 'POST', status: 202, body: { caseType: 'MEDICAL_EXPENSE_SUPPORT' } });
  assert.equal(help.payload.supportCase.status, 'PENDING_HUMAN_REVIEW');
  assert.match(help.payload.supportCase.message, /not an insurer claim submission/);

  await admin.request('/api/auth/login', { method: 'POST', status: 200, body: { email: 'ops-protection@example.test', password: 'VeryStrongOpsPassword!2026' } });
  const adminCases = await admin.request('/api/admin/worker-support-cases');
  assert.equal(adminCases.payload.supportCases.length, 1);
  await admin.request(`/api/admin/worker-support-cases/${help.payload.supportCase.id}`, { method: 'PATCH', status: 200, body: {
    status: 'IN_PROGRESS', resolutionNote: 'Support agent assigned to contact the worker.',
  } });
  await admin.request(`/api/admin/worker-incidents/${incident.payload.incident.id}`, { method: 'PATCH', status: 200, body: { status: 'SAFETY_REVIEW' } });
  const auditCount = app.db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action IN ('WORKER_SUPPORT_CASE_UPDATED','WORKER_INCIDENT_STATUS_UPDATED')").get().n;
  assert.equal(auditCount, 2, 'admin case and incident actions are audited');
});

test('Travel Connect requires traveller consent, verified agencies and authorized ticket partners; revenue remains disabled until approved', async (t) => {
  const app = await setup(t, { bootstrapAdminEmail: 'ops-travel@example.test', bootstrapAdminPassword: 'VeryStrongOpsPassword!2026' });
  const customer = client(app.baseUrl);
  const agency = client(app.baseUrl);
  const admin = client(app.baseUrl);
  await customer.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'travel.customer@example.test', displayName: 'Travel Customer', password: 'SafePassword!234', role: 'customer',
  } });
  await agency.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'travel.agency@example.test', displayName: 'Travel Agency User', password: 'AnotherSafe!234', role: 'business',
  } });
  const departureDate = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const requestBody = { travelMode: 'TRAIN', origin: 'Vijayawada', destination: 'Hyderabad', departureDate, adults: 1, children: 0, notes: 'Prefer daytime train.' };
  const noConsent = await customer.request('/api/travel/requests', { method: 'POST', body: requestBody });
  assert.equal(noConsent.response.status, 400, 'travel itineraries must not be exposed without explicit opt-in');
  const created = await customer.request('/api/travel/requests', { method: 'POST', status: 201, body: { ...requestBody, shareWithVerifiedAgencies: true } });
  assert.equal(created.payload.request.travelMode, 'TRAIN');
  assert.equal(created.payload.request.offers.length, 0);
  assert.equal(app.db.prepare('SELECT share_with_verified_agencies FROM travel_requests WHERE id=?').get(created.payload.request.id).share_with_verified_agencies, 1);

  const application = await agency.request('/api/travel/agencies', { method: 'POST', status: 202, body: {
    agencyName: 'Example Travel Services', registrationType: 'Registered travel agency', licenseReference: 'AGENCY-REG-2026-001',
  } });
  const pendingQueue = await agency.request('/api/travel/agent/requests');
  assert.equal(pendingQueue.response.status, 403, 'an unverified agency cannot see requests');
  await admin.request('/api/auth/login', { method: 'POST', status: 200, body: { email: 'ops-travel@example.test', password: 'VeryStrongOpsPassword!2026' } });
  const missingDecisionNote = await admin.request(`/api/admin/travel/agencies/${application.payload.agency.id}`, { method: 'PATCH', body: { status: 'VERIFIED' } });
  assert.equal(missingDecisionNote.response.status, 400, 'agency verification requires recorded diligence notes');
  await admin.request(`/api/admin/travel/agencies/${application.payload.agency.id}`, { method: 'PATCH', status: 200, body: {
    status: 'VERIFIED', verificationNote: 'Registration evidence checked by operations.'
  } });
  const agentQueue = await agency.request('/api/travel/agent/requests');
  assert.equal(agentQueue.payload.requests.length, 1, 'only opt-in travel requests are visible to verified agencies');
  assert.equal(agentQueue.payload.requests[0].id, created.payload.request.id);

  const inactivePartner = await app.db.prepare('SELECT status FROM travel_partners WHERE code=?').get('IRCTC_PSP');
  assert.equal(inactivePartner.status, 'PARTNER_REQUIRED');
  const offerBody = {
    partnerCode: 'IRCTC_PSP', summary: 'Example train itinerary; availability checked with partner.',
    farePaise: 120000, taxesPaise: 10000, serviceFeePaise: 5000,
    availabilityCheckedAt: new Date().toISOString(), validUntil: new Date(Date.now() + 3600000).toISOString(),
    cancellationSummary: 'Provider cancellation and refund conditions apply.',
  };
  const blockedOffer = await agency.request(`/api/travel/requests/${created.payload.request.id}/offers`, { method: 'POST', body: offerBody });
  assert.equal(blockedOffer.response.status, 409, 'agents cannot quote through an unapproved provider route');
  await admin.request('/api/admin/travel/partners/IRCTC_PSP', { method: 'PATCH', status: 200, body: {
    status: 'ACTIVE', authorizationConfirmed: true, statusNote: 'Partner contract and test credentials reviewed by compliance.'
  } });
  const offer = await agency.request(`/api/travel/requests/${created.payload.request.id}/offers`, { method: 'POST', status: 201, body: offerBody });
  assert.equal(offer.payload.offer.totalPaise, 135000, 'the quote exposes the itemized total');
  const selected = await customer.request(`/api/travel/requests/${created.payload.request.id}/select-offer`, { method: 'POST', status: 200, body: { offerId: offer.payload.offer.id } });
  assert.equal(selected.payload.request.status, 'BOOKING_IN_PROGRESS');
  const agentReport = await agency.request(`/api/travel/requests/${created.payload.request.id}/confirm-booking`, { method: 'POST', status: 200, body: { bookingReference: 'TRAINPNR123456' } });
  assert.equal(agentReport.payload.booking.status, 'BOOKING_REPORTED');
  assert.equal(agentReport.payload.booking.bookingReferenceMasked, 'TR•••456');
  assert.match(agentReport.payload.booking.message, /not independently validated/);
  const support = await customer.request(`/api/travel/requests/${created.payload.request.id}/support`, { method: 'POST', status: 202, body: {
    caseType: 'REFUND', description: 'Please ask the authorized agent to review refund eligibility.'
  } });
  assert.equal(support.payload.supportCase.status, 'OPEN');
  const requestAfterSupport = await customer.request(`/api/travel/requests/${created.payload.request.id}`);
  assert.equal(requestAfterSupport.payload.request.status, 'REFUND_SUPPORT');
  assert.equal(requestAfterSupport.payload.request.supportCases.length, 1);
  const adminSupport = await admin.request('/api/admin/travel/support-cases');
  assert.equal(adminSupport.payload.supportCases.length, 1);
  await admin.request(`/api/admin/travel/support-cases/${support.payload.supportCase.id}`, { method: 'PATCH', status: 200, body: {
    status: 'WAITING_FOR_PARTNER', resolutionNote: 'Waiting for the authorized ticketing partner response.'
  } });

  const publicRevenue = await customer.request('/api/revenue/disclosures');
  assert.equal(publicRevenue.payload.revenue.every((item) => item.enabled === false), true, 'all revenue rules are disabled in development by default');
  const adminRules = await admin.request('/api/admin/revenue-rules');
  assert.equal(adminRules.payload.revenueRules.length, 8, 'monetization includes services, travel, business, sponsored, pool, membership and pay-per-use rules');
  const enabledWithoutNote = await admin.request('/api/admin/revenue-rules/SERVICE', { method: 'PATCH', body: {
    providerCommissionBps: 750, customerFeePaise: 0, enabled: true, disclosure: 'Service commission is charged only after successful and reconciled completion.'
  } });
  assert.equal(enabledWithoutNote.response.status, 400, 'fee activation requires authorization review evidence');
  const enabledWithoutTravelAuthority = await admin.request('/api/admin/revenue-rules/TRAVEL', { method: 'PATCH', body: {
    providerCommissionBps: 500, customerFeePaise: 0, enabled: true, disclosure: 'Partner-commission terms are shown before booking and are contractual.', authorizationNote: 'Legal review completed.'
  } });
  assert.equal(enabledWithoutTravelAuthority.response.status, 400, 'travel revenue cannot be enabled without explicit partner fee authority');
  const serviceRule = await admin.request('/api/admin/revenue-rules/SERVICE', { method: 'PATCH', status: 200, body: {
    providerCommissionBps: 750, customerFeePaise: 0, enabled: true,
    disclosure: 'Service commission is charged only after successful and reconciled completion.',
    authorizationNote: 'Commercial model and payment process reviewed by finance.'
  } });
  assert.equal(serviceRule.payload.revenueRule.providerCommissionBps, 750);
  assert.equal(serviceRule.payload.revenueRule.enabled, 1);
  const updatedPublic = await customer.request('/api/revenue/disclosures');
  assert.equal(updatedPublic.payload.revenue.find((item) => item.division === 'SERVICE').enabled, true);
  const poolFeeWithoutAuthority = await admin.request('/api/admin/revenue-rules/POOL_PASSENGER', { method: 'PATCH', body: {
    providerCommissionBps: 1500, customerFeePaise: 0, enabled: true,
    disclosure: 'Pooling fee is disclosed before the trip and only charged under authorized settlement.',
    authorizationNote: 'Commercial and payment review completed.',
  } });
  assert.equal(poolFeeWithoutAuthority.response.status, 400, 'pool commission cannot be enabled without State and payment authorization');
  const excessivePoolCommission = await admin.request('/api/admin/revenue-rules/POOL_PASSENGER', { method: 'PATCH', body: {
    providerCommissionBps: 2500, customerFeePaise: 0, enabled: true,
    disclosure: 'Pooling fee is disclosed before the trip and only charged under authorized settlement.',
    authorizationNote: 'Commercial and payment review completed.', poolingAuthorityConfirmed: true,
  } });
  assert.equal(excessivePoolCommission.response.status, 400, 'passenger pool commission is capped at 20 percent in line with the driver payout floor when the aggregator guidelines apply');
  const poolCommission = await admin.request('/api/admin/revenue-rules/POOL_PASSENGER', { method: 'PATCH', status: 200, body: {
    providerCommissionBps: 1500, customerFeePaise: 0, enabled: true,
    disclosure: 'Pooling fee is disclosed before the trip and only charged under authorized settlement.',
    authorizationNote: 'Commercial, legal and provider settlement review completed.', poolingAuthorityConfirmed: true,
  } });
  assert.equal(poolCommission.payload.revenueRule.enabled, 1);
  const membership = await admin.request('/api/admin/revenue-rules/MEMBERSHIP', { method: 'PATCH', status: 200, body: {
    providerCommissionBps: 0, customerFeePaise: 19900, enabled: true,
    disclosure: 'Optional membership price is monthly, renews monthly and can be cancelled in account settings.',
    authorizationNote: 'Subscription terms, cancellation and billing review completed.',
  } });
  assert.equal(membership.payload.revenueRule.collectionMode, 'SUBSCRIPTION');
  const payPerUseWithCommission = await admin.request('/api/admin/revenue-rules/PAY_PER_USE', { method: 'PATCH', body: {
    providerCommissionBps: 100, customerFeePaise: 500, enabled: false,
    disclosure: 'This fee is disclosed before an eligible completed booking is confirmed.',
  } });
  assert.equal(payPerUseWithCommission.response.status, 400, 'fixed pay-per-use fees cannot also silently apply a provider commission');
});

test('USEME Pool blocks unapproved passenger routes, protects vehicle identity and supports authorized seat requests', async (t) => {
  const app = await setup(t, { bootstrapAdminEmail: 'pool-admin@example.test', bootstrapAdminPassword: 'VeryStrongPoolAdmin!2026' });
  const host = client(app.baseUrl);
  const passenger = client(app.baseUrl);
  const admin = client(app.baseUrl);
  const outsider = client(app.baseUrl);
  await host.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'pool.host@example.test', displayName: 'Journey Host', password: 'SafePassword!234', role: 'worker', phone: '+919876543210',
  } });
  await passenger.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'pool.passenger@example.test', displayName: 'Journey Passenger', password: 'AnotherSafe!234', role: 'customer',
  } });
  await outsider.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'pool.outsider@example.test', displayName: 'Other User', password: 'DifferentSafe!234', role: 'customer',
  } });

  const initialRules = await passenger.request('/api/pool/rules?region=IN-AP');
  assert.ok(initialRules.payload.rules.some((r) => r.poolKind === 'PASSENGER' && r.vehicleClass === 'CAR' && r.status === 'PENDING_LEGAL_REVIEW'));
  const deniedAdmin = await passenger.request('/api/admin/pool/rules');
  assert.equal(deniedAdmin.response.status, 403, 'customers cannot read admin pooling controls');

  const registered = await host.request('/api/pool/vehicles', { method: 'POST', status: 201, body: {
    vehicleClass: 'CAR', usageType: 'PRIVATE_NON_TRANSPORT', registrationNumber: 'AP39AB1234', seatCapacity: 5,
  } });
  const vehicleId = registered.payload.vehicle.id;
  assert.equal(registered.payload.vehicle.registrationLast4, '1234');
  assert.equal(JSON.stringify(registered.payload).includes('AP39AB1234'), false, 'full registration is not returned by public vehicle APIs');
  const storedVehicle = app.db.prepare('SELECT registration_encrypted,registration_fingerprint FROM pool_vehicles WHERE id=?').get(vehicleId);
  assert.notEqual(storedVehicle.registration_encrypted, 'AP39AB1234');
  assert.notEqual(storedVehicle.registration_fingerprint, 'AP39AB1234');

  const createTripBody = {
    poolKind: 'PASSENGER', vehicleId, regionCode: 'IN-AP', originArea: 'Vijayawada', destinationArea: 'Guntur',
    departureAt: new Date(Date.now() + 48 * 3600000).toISOString(), notes: 'One small suitcase only.',
    contributionMode: 'COST_SHARE', contributionAmountPaise: 5000, estimatedTripCostPaise: 20000, seatsOffered: 2,
  };
  const draftBeforeApproval = await host.request('/api/pool/trips', { method: 'POST', status: 201, body: createTripBody });
  assert.equal(draftBeforeApproval.payload.trip.status, 'DRAFT', 'unapproved state and unverified vehicle cannot create a public ride');
  const publicBeforeApproval = await passenger.request('/api/pool/trips?origin=Vijayawada&destination=Guntur&kind=PASSENGER');
  assert.equal(publicBeforeApproval.payload.trips.length, 0, 'drafts are never visible in public search');

  const adminLogin = await admin.request('/api/auth/login', { method: 'POST', status: 200, body: {
    email: 'pool-admin@example.test', password: 'VeryStrongPoolAdmin!2026',
  } });
  assert.ok(adminLogin.payload.user.roles.includes('admin'));
  const activationMissingAuthority = await admin.request('/api/admin/pool/rules/IN-AP/PASSENGER/CAR', { method: 'PATCH', body: {
    status: 'ACTIVE', legalReviewReference: 'LEGAL-OPINION-AP-2026', insuranceReviewReference: 'Insurance reviewed',
    reviewNote: 'This note is long enough to be accepted but an authority reference is deliberately omitted.',
  } });
  assert.equal(activationMissingAuthority.response.status, 400, 'pooling activation requires formal references and a detailed legal review');

  const docs = ['DRIVER_LICENCE', 'REGISTRATION', 'MOTOR_INSURANCE', 'STATE_POOL_AUTHORIZATION'];
  const docIds = [];
  for (const documentType of docs) {
    const submitted = await host.request(`/api/pool/vehicles/${vehicleId}/documents`, { method: 'POST', status: 202, body: {
      documentType, privateVaultReference: `vault-object-${documentType.toLowerCase()}-2026`,
    } });
    docIds.push(submitted.payload.document.id);
  }
  const adminDocs = await admin.request(`/api/admin/pool/vehicles/${vehicleId}/documents`);
  assert.equal(adminDocs.payload.documents.length, docs.length);
  assert.equal(JSON.stringify(adminDocs.payload).includes('vault-object'), false, 'storage object keys are not exposed to the admin browser');
  for (const documentId of docIds) {
    await admin.request(`/api/admin/pool/vehicles/${vehicleId}/documents/${documentId}`, { method: 'PATCH', status: 200, body: {
      status: 'VERIFIED', reviewNote: 'Checked against current document evidence in secure review process.',
    } });
  }
  const activation = await admin.request('/api/admin/pool/rules/IN-AP/PASSENGER/CAR', { method: 'PATCH', status: 200, body: {
    status: 'ACTIVE', operatingMode: 'DIRECT_AGGREGATOR', legalReviewReference: 'LEGAL-OPINION-AP-2026',
    transportAuthorityReference: 'AP-TRANSPORT-WRITTEN-APPROVAL-001', aggregatorLicenceReference: 'AP-AGGREGATOR-LICENCE-0001',
    insuranceReviewReference: 'PASSENGER-AND-DRIVER-POLICY-REVIEW-001',
    reviewNote: 'Full legal, transport-authority, aggregator-licence and insurance review has been completed and recorded for this exact vehicle class.',
  } });
  assert.equal(activation.payload.rule.status, 'ACTIVE');

  const unverifiedTrip = await host.request('/api/pool/trips', { method: 'POST', status: 201, body: {
    ...createTripBody, departureAt: new Date(Date.now() + 72 * 3600000).toISOString(),
  } });
  // All documents are verified above; the published state is permitted only after the full rule gate is met.
  assert.equal(unverifiedTrip.payload.trip.status, 'PUBLISHED');
  assert.equal(unverifiedTrip.payload.trip.registrationNumber, undefined);
  assert.equal(JSON.stringify(unverifiedTrip.payload).includes('+919876543210'), false, 'pool listings do not reveal original mobile numbers');
  const publicTrips = await passenger.request('/api/pool/trips?origin=Vijayawada&destination=Guntur&kind=PASSENGER');
  assert.equal(publicTrips.payload.trips.length, 1);
  assert.equal(publicTrips.payload.trips[0].hostName, 'Journey Host');
  const join = await passenger.request(`/api/pool/trips/${unverifiedTrip.payload.trip.id}/requests`, { method: 'POST', status: 201, body: {
    quantity: 2, message: 'Two seats requested. Can meet at the main pickup point.',
  } });
  const hostQueue = await host.request('/api/pool/trips/me');
  assert.equal(hostQueue.payload.hosted[0].requests[0].id, join.payload.request.id, 'trip hosts can review incoming requests in their dashboard');
  assert.equal(join.payload.request.amountPaise, 10000);
  assert.match(join.payload.request.message, /No payment is collected/);
  const accept = await host.request(`/api/pool/trips/${unverifiedTrip.payload.trip.id}/requests/${join.payload.request.id}/respond`, { method: 'POST', status: 200, body: { decision: 'ACCEPT' } });
  assert.equal(accept.payload.trip.status, 'FULL');
  assert.equal(accept.payload.trip.requests[0].status, 'ACCEPTED');
  const noLongerAvailable = await passenger.request('/api/pool/trips?origin=Vijayawada&destination=Guntur&kind=PASSENGER');
  assert.equal(noLongerAvailable.payload.trips.length, 0, 'full trips are removed from discovery');
  const otherRequest = await outsider.request(`/api/pool/trips/${unverifiedTrip.payload.trip.id}/requests`, { method: 'POST', body: { quantity: 1 } });
  assert.equal(otherRequest.response.status, 409, 'full trips reject further seat requests');
  const secondTrip = await host.request('/api/pool/trips', { method: 'POST', status: 201, body: {
    ...createTripBody, departureAt: new Date(Date.now() + 96 * 3600000).toISOString(),
  } });
  const secondJoin = await passenger.request(`/api/pool/trips/${secondTrip.payload.trip.id}/requests`, { method: 'POST', status: 201, body: { quantity: 1 } });
  await host.request(`/api/pool/trips/${secondTrip.payload.trip.id}/requests/${secondJoin.payload.request.id}/respond`, { method: 'POST', status: 200, body: { decision: 'ACCEPT' } });
  await host.request(`/api/pool/trips/${secondTrip.payload.trip.id}/cancel`, { method: 'POST', status: 200, body: { reason: 'Host vehicle unavailable; trip cancelled.' } });
  const passengerPoolHistory = await passenger.request('/api/pool/trips/me');
  assert.ok(passengerPoolHistory.payload.joined.some((r) => r.myRequest.status === 'CANCELLED'), 'accepted seats are explicitly cancelled if the host cancels before departure');
  const invalidSearch = await passenger.request(`/api/pool/trips?origin=${'x'.repeat(141)}`);
  assert.equal(invalidSearch.response.status, 400, 'search terms are length bounded');
  const audit = app.db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action IN ('POOL_MARKET_RULE_UPDATED','POOL_VEHICLE_DOCUMENT_REVIEWED')").get();
  assert.ok(audit.n >= 5, 'market and document decisions are auditable');
});

test('USEME Pool supports shared freight capacity only with commercial vehicle and goods permits', async (t) => {
  const app = await setup(t, { bootstrapAdminEmail: 'pool-cargo-admin@example.test', bootstrapAdminPassword: 'VeryStrongPoolAdmin!2026' });
  const host = client(app.baseUrl);
  const customer = client(app.baseUrl);
  const admin = client(app.baseUrl);
  await host.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'freight.host@example.test', displayName: 'Freight Host', password: 'SafePassword!234', role: 'worker',
  } });
  await customer.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'freight.customer@example.test', displayName: 'Freight Customer', password: 'AnotherSafe!234', role: 'customer',
  } });
  const privateTruck = await host.request('/api/pool/vehicles', { method: 'POST', status: 201, body: {
    vehicleClass: 'TRUCK', usageType: 'PRIVATE_NON_TRANSPORT', registrationNumber: 'AP16AB1234', payloadCapacityKg: 10000,
  } });
  const privateGoods = await host.request('/api/pool/trips', { method: 'POST', body: {
    poolKind: 'GOODS', vehicleId: privateTruck.payload.vehicle.id, originArea: 'Vijayawada', destinationArea: 'Guntur',
    departureAt: new Date(Date.now()+48*3600000).toISOString(), contributionMode: 'COST_SHARE', contributionAmountPaise: 5000,
    estimatedTripCostPaise: 20000, cargoCapacityKg: 1000,
  } });
  assert.equal(privateGoods.response.status, 400, 'private-use trucks cannot be used for goods pooling');

  const truck = await host.request('/api/pool/vehicles', { method: 'POST', status: 201, body: {
    vehicleClass: 'TRUCK', usageType: 'COMMERCIAL_TRANSPORT', registrationNumber: 'AP16CD5678', payloadCapacityKg: 10000,
  } });
  await admin.request('/api/auth/login', { method: 'POST', status: 200, body: {
    email: 'pool-cargo-admin@example.test', password: 'VeryStrongPoolAdmin!2026',
  } });
  const required = ['DRIVER_LICENCE','REGISTRATION','MOTOR_INSURANCE','PERMIT','FITNESS','PUC','GOODS_CARRIAGE_PERMIT','GOODS_IN_TRANSIT_INSURANCE'];
  for (const documentType of required) {
    const d = await host.request(`/api/pool/vehicles/${truck.payload.vehicle.id}/documents`, { method: 'POST', status: 202, body: {
      documentType, privateVaultReference: `secure-vault-${documentType.toLowerCase()}-ref`,
    } });
    await admin.request(`/api/admin/pool/vehicles/${truck.payload.vehicle.id}/documents/${d.payload.document.id}`, { method: 'PATCH', status: 200, body: {
      status: 'VERIFIED', reviewNote: 'Current permit and insurance evidence checked by authorized reviewer.',
    } });
  }
  await admin.request('/api/admin/pool/rules/IN-AP/GOODS/TRUCK', { method: 'PATCH', status: 200, body: {
    status: 'ACTIVE', legalReviewReference: 'FREIGHT-LEGAL-REVIEW-2026', transportAuthorityReference: 'AP-COMMERCIAL-GOODS-PERMIT-REF',
    aggregatorLicenceReference: 'AP-AGGREGATOR-LICENCE-GOODS-REF', insuranceReviewReference: 'GOODS-IN-TRANSIT-INSURANCE-REVIEW',
    reviewNote: 'Cargo pooling legal classification, freight authorization, aggregator licence and goods-in-transit insurance are approved for this region and truck category.',
  } });
  const trip = await host.request('/api/pool/trips', { method: 'POST', status: 201, body: {
    poolKind: 'GOODS', vehicleId: truck.payload.vehicle.id, regionCode: 'IN-AP', originArea: 'Vijayawada warehouse', destinationArea: 'Guntur market',
    departureAt: new Date(Date.now()+60*3600000).toISOString(), contributionMode: 'COMMERCIAL_QUOTE', contributionAmountPaise: 8000,
    cargoCapacityKg: 1000, notes: 'Dry goods only; no dangerous goods.',
  } });
  assert.equal(trip.payload.trip.status, 'PUBLISHED');
  const request = await customer.request(`/api/pool/trips/${trip.payload.trip.id}/requests`, { method: 'POST', status: 201, body: {
    quantity: 250, message: '250 kg of packaged household goods.',
  } });
  assert.equal(request.payload.request.amountPaise, 20000, 'shared freight quote is calculated by 100 kg units');
  const accepted = await host.request(`/api/pool/trips/${trip.payload.trip.id}/requests/${request.payload.request.id}/respond`, { method: 'POST', status: 200, body: { decision: 'ACCEPT' } });
  assert.equal(accepted.payload.trip.cargoRemainingKg, 750);
});

test('malformed session cookie is rejected as unauthenticated, not treated as an internal server error', async (t) => {
  const app = await setup(t);
  const response = await fetch(`${app.baseUrl}/api/me`, { headers: { Cookie: 'useme_session=%' } });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: 'Authentication is required.' });
});


test('booking currency is snapshotted and quotations/additional work use exact ISO minor units', async (t) => {
  const app = await setup(t);
  const customer = client(app.baseUrl);
  const worker = client(app.baseUrl);

  await customer.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'currency-customer@example.test', displayName: 'Currency Customer', password: 'SafePassword!234', role: 'customer',
  } });
  await customer.request('/api/me/preferences', { method: 'PATCH', status: 200, body: { currency: 'USD' } });

  const categories = await customer.request('/api/marketplace/categories');
  const category = categories.payload.categories.find((item) => item.slug === 'handyman-service');
  assert.ok(category);

  const bookingResponse = await customer.request('/api/bookings', { method: 'POST', status: 201, body: {
    categoryId: category.id, title: 'Repair a kitchen cabinet', description: 'The cabinet hinge is loose.',
    serviceAddress: 'Benz Circle, Vijayawada',
  } });
  const bookingId = bookingResponse.payload.booking.id;
  assert.equal(bookingResponse.payload.booking.currency, 'USD');
  assert.equal(bookingResponse.payload.booking.agreedAmountMinor, null);
  assert.equal(bookingResponse.payload.booking.agreedAmountPaise, null);

  const workerResponse = await worker.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'currency-worker@example.test', displayName: 'Currency Worker', password: 'AnotherSafe!234', role: 'worker',
  } });
  assert.ok(workerResponse.payload.user.roles.includes('worker'));
  await worker.request('/api/worker/profile', { method: 'PUT', status: 200, body: {
    headline: 'Cabinet repair specialist', bio: 'Furniture repair and fitting.', experienceYears: 5, categoryIds: [category.id],
  } });

  const opportunities = await worker.request('/api/worker/opportunities');
  assert.equal(opportunities.payload.opportunities[0].currency, 'USD');

  const oldPaisePayload = await worker.request('/api/bookings/' + bookingId + '/offers', { method: 'POST', body: {
    lineItems: [{ itemType: 'LABOUR', description: 'Cabinet repair labour', amountPaise: 12000 }],
  } });
  assert.equal(oldPaisePayload.response.status, 400, 'legacy paise fields cannot be used for non-INR bookings');

  const wrongCurrency = await worker.request('/api/bookings/' + bookingId + '/offers', { method: 'POST', body: {
    currency: 'EUR', lineItems: [{ itemType: 'LABOUR', description: 'Cabinet repair labour', amountMinor: 12000, currency: 'EUR' }],
  } });
  assert.equal(wrongCurrency.response.status, 400, 'a quote cannot change the currency selected at booking creation');

  const booleanMinor = await worker.request('/api/bookings/' + bookingId + '/offers', { method: 'POST', body: {
    currency: 'USD', lineItems: [{ itemType: 'LABOUR', description: 'Cabinet repair labour', amountMinor: true, currency: 'USD' }],
  } });
  assert.equal(booleanMinor.response.status, 400, 'boolean values are not integer money');

  const exponentMinor = await worker.request('/api/bookings/' + bookingId + '/offers', { method: 'POST', body: {
    currency: 'USD', lineItems: [{ itemType: 'LABOUR', description: 'Cabinet repair labour', amountMinor: '1e3', currency: 'USD' }],
  } });
  assert.equal(exponentMinor.response.status, 400, 'integer minor-unit strings must use canonical digit notation');

  const offerResponse = await worker.request('/api/bookings/' + bookingId + '/offers', { method: 'POST', status: 201, body: {
    currency: 'USD',
    lineItems: [{ itemType: 'LABOUR', description: 'Cabinet repair labour', amountMinor: 12345, currency: 'USD' }],
  } });
  const offer = offerResponse.payload.offer;
  assert.equal(offer.amountMinor, 12345);
  assert.equal(offer.currency, 'USD');
  assert.equal(offer.amountPaise, null);
  assert.equal(offer.lineItems[0].amountMinor, 12345);
  assert.equal(offer.lineItems[0].amountPaise, null);
  const offerStorage = app.db.prepare('SELECT amount_paise AS legacyPaise, amount_minor AS amountMinor, currency FROM booking_offers WHERE id = ?').get(offer.id);
  assert.deepEqual({ ...offerStorage }, { legacyPaise: 0, amountMinor: 12345, currency: 'USD' });
  const lineStorage = app.db.prepare('SELECT amount_paise AS legacyPaise, amount_minor AS amountMinor FROM booking_offer_line_items WHERE offer_id = ?').get(offer.id);
  assert.deepEqual({ ...lineStorage }, { legacyPaise: 0, amountMinor: 12345 });

  const accepted = await customer.request('/api/bookings/' + bookingId + '/select-offer', {
    method: 'POST', status: 200, body: { offerId: offer.id },
  });
  assert.equal(accepted.payload.booking.agreedAmountMinor, 12345);
  assert.equal(accepted.payload.booking.agreedAmountPaise, null);

  await worker.request('/api/bookings/' + bookingId + '/status', { method: 'POST', status: 200, body: { status: 'EN_ROUTE' } });
  await worker.request('/api/bookings/' + bookingId + '/status', { method: 'POST', status: 200, body: { status: 'ARRIVED' } });
  const change = await worker.request('/api/bookings/' + bookingId + '/change-requests', { method: 'POST', status: 201, body: {
    description: 'Replace the damaged cabinet hinge.', additionalAmountMinor: 1200, currency: 'USD',
  } });
  assert.equal(change.payload.changeRequest.additionalAmountMinor, 1200);
  assert.equal(change.payload.changeRequest.additionalAmountPaise, null);
  assert.equal(change.payload.changeRequest.currency, 'USD');
  const changeStorage = app.db.prepare('SELECT additional_amount_paise AS legacyPaise, additional_amount_minor AS amountMinor FROM booking_change_requests WHERE id = ?').get(change.payload.changeRequest.id);
  assert.deepEqual({ ...changeStorage }, { legacyPaise: 0, amountMinor: 1200 });

  const approved = await customer.request('/api/bookings/' + bookingId + '/change-requests/' + change.payload.changeRequest.id + '/respond', {
    method: 'POST', status: 200, body: { decision: 'APPROVE' },
  });
  assert.equal(approved.payload.booking.agreedAmountMinor, 13545);
  assert.equal(approved.payload.booking.agreedAmountPaise, null);
  assert.equal(approved.payload.booking.changeRequests[0].additionalAmountMinor, 1200);
  assert.equal(approved.payload.booking.changeRequests[0].additionalAmountPaise, null);
});
