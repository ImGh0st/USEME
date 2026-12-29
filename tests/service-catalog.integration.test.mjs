import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../apps/api/server.mjs';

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
  };
}

async function setup(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'useme-catalog-test-'));
  const app = createApp({
    dbPath: path.join(root, 'catalog.sqlite'), uploadDir: path.join(root, 'uploads'), nodeEnv: 'test', cookieSecure: false,
    bootstrapAdminEmail: 'catalog-admin@example.test', bootstrapAdminPassword: 'CatalogAdmin!Password2026',
  });
  t.after(async () => {
    await new Promise((resolve) => app.server.close(resolve));
    app.db.close();
    rmSync(root, { recursive: true, force: true });
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  return { ...app, baseUrl: `http://127.0.0.1:${app.server.address().port}` };
}

test('service catalogue exposes key requested services with explicit activation gates', async (t) => {
  const app = await setup(t);
  const customer = client(app.baseUrl);
  const publicCatalog = await customer.request('/api/marketplace/categories', { status: 200 });
  const categories = publicCatalog.payload.categories;
  const bySlug = new Map(categories.map((item) => [item.slug, item]));
  const requiredSlugs = [
    'electrician-service','plumbing-service','carpenter-service','welding-service','mechanical-service','gas-connection-service',
    'water-tank-cleaning','bathroom-deep-cleaning','ac-service','ac-installation','washing-machine-service',
    'puncture-tyre-repair','vehicle-washing','roadside-fuel','packers-movers','xerox-delivery','drinking-water-delivery',
    'laundry-wash-fold','laundry-ironing','house-cleaning','sweeping-sanitation','home-cooking','caretaking-service',
    'home-haircut','home-massage','event-planner','function-hall','doctor-home-consultation','physiotherapy-home',
    'ambulance-service','house-rentals','locksmith-service','key-duplication','plantation-service','gardening-service',
  ];
  for (const slug of requiredSlugs) assert.ok(bySlug.has(slug), `catalogue should expose ${slug}`);
  assert.ok(categories.length >= 65, `expected broad service catalogue, got ${categories.length} rows`);
  assert.match(bySlug.get('puncture-tyre-repair').searchKeywords, /puncher/i, 'common spelling should be searchable');
  assert.equal(bySlug.get('home-services').availabilityStatus, 'CATEGORY', 'divisions are not directly bookable');
  assert.equal(bySlug.get('doctor-home-consultation').availabilityStatus, 'LICENSE_REQUIRED');
  assert.equal(bySlug.get('ambulance-service').availabilityStatus, 'PARTNER_REQUIRED');
  assert.equal(bySlug.get('roadside-fuel').availabilityStatus, 'PARTNER_REQUIRED');
});

test('gated services cannot be booked; customers can register interest and admins can activate after checks', async (t) => {
  const app = await setup(t);
  const customer = client(app.baseUrl);
  await customer.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'customer-catalog@example.test', displayName: 'Catalog Customer', password: 'GoodCustomerPassword!2026', role: 'customer',
  } });
  const { payload: { categories } } = await customer.request('/api/marketplace/categories');
  const get = (slug) => categories.find((category) => category.slug === slug);
  const homeDivision = get('home-services');
  const divisionBooking = await customer.request('/api/bookings', { method: 'POST', body: {
    categoryId: homeDivision.id, title: 'Book home services division', description: 'This should require a specific service.', serviceAddress: 'Benz Circle, Vijayawada',
  } });
  assert.equal(divisionBooking.response.status, 409, 'division rows cannot be booked directly');
  const doctor = get('doctor-home-consultation');
  const worker = client(app.baseUrl);
  await worker.request('/api/auth/register', { method: 'POST', status: 201, body: { email: 'gated-worker@example.test', displayName: 'Gated Worker', password: 'GatedWorkerPassword!2026', role: 'worker' } });
  const gatedSkill = await worker.request('/api/worker/profile', { method: 'PUT', body: { headline: 'Doctor', experienceYears: 1, categoryIds: [doctor.id] } });
  assert.equal(gatedSkill.response.status, 400, 'providers cannot advertise a gated service before approval');
  const unavailableBooking = await customer.request('/api/bookings', { method: 'POST', body: {
    categoryId: doctor.id, title: 'Home doctor consultation', description: 'Need a qualified doctor home visit.', serviceAddress: 'Benz Circle, Vijayawada',
  } });
  assert.equal(unavailableBooking.response.status, 409, 'a displayed but unapproved healthcare service must remain blocked');
  assert.match(unavailableBooking.payload.error, /not open yet/i);

  const interest = await customer.request('/api/marketplace/category-interest', { method: 'POST', status: 201, body: { categoryId: doctor.id, note: 'Please notify me when verified.' } });
  assert.equal(interest.payload.interest.status, 'OPEN');
  const duplicate = await customer.request('/api/marketplace/category-interest', { method: 'POST', status: 201, body: { categoryId: doctor.id, note: 'Still interested.' } });
  assert.equal(duplicate.payload.interest.id, interest.payload.interest.id, 'one open interest record per user/category');

  const admin = client(app.baseUrl);
  await admin.request('/api/auth/login', { method: 'POST', status: 200, body: { email: 'catalog-admin@example.test', password: 'CatalogAdmin!Password2026' } });
  const queue = await admin.request('/api/admin/category-interests', { status: 200 });
  assert.equal(queue.payload.interests.length, 1);
  await admin.request(`/api/admin/category-interests/${interest.payload.interest.id}`, { method: 'PATCH', status: 200, body: { status: 'RESOLVED', note: 'Customer was informed of current availability.' } });
  const reopened = await customer.request('/api/marketplace/category-interest', { method: 'POST', status: 201, body: { categoryId: doctor.id } });
  assert.equal(reopened.payload.interest.status, 'OPEN', 'a customer can reopen interest after a prior resolution');

  await admin.request(`/api/admin/categories/${doctor.id}/launch-status`, { method: 'PATCH', status: 200, body: {
    launchStatus: 'AVAILABLE', reviewNote: 'Provider credentials, clinical scope and regional permissions were reviewed by operations.',
  } });
  const booking = await customer.request('/api/bookings', { method: 'POST', status: 201, body: {
    categoryId: doctor.id, title: 'Home doctor consultation', description: 'Need a qualified doctor home visit.', serviceAddress: 'Benz Circle, Vijayawada',
  } });
  assert.equal(booking.payload.booking.categoryName, 'Doctor home consultation');
});

test('available categories are bookable while division rows are not offered as service leaves in the web contract', async (t) => {
  const app = await setup(t);
  const customer = client(app.baseUrl);
  await customer.request('/api/auth/register', { method: 'POST', status: 201, body: {
    email: 'laundry-customer@example.test', displayName: 'Laundry Customer', password: 'LaundryCustomer!2026', role: 'customer',
  } });
  const { payload: { categories } } = await customer.request('/api/marketplace/categories');
  const laundry = categories.find((item) => item.slug === 'laundry-wash-fold');
  assert.equal(laundry.availabilityStatus, 'AVAILABLE');
  assert.ok(laundry.parentId);
  const booking = await customer.request('/api/bookings', { method: 'POST', status: 201, body: {
    categoryId: laundry.id, title: 'Laundry wash and fold', description: 'Collect, wash, fold and return clothes.', serviceAddress: 'Governorpet, Vijayawada',
  } });
  assert.equal(booking.payload.booking.categoryName, 'Laundry washing & folding');
});
