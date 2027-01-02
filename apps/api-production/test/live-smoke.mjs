import assert from 'node:assert/strict';

const baseUrl = process.env.USEME_API_URL || 'http://127.0.0.1:4200/api';
const origin = new URL(baseUrl).origin;
const email = `smoke-${Date.now()}@example.test`;
const password = 'A-safe-useme-smoke-password-2027';
const headers = {
  'content-type': 'application/json',
  'x-useme-client': 'web',
  origin
};

async function get(path, options = {}) {
  return fetch(new URL(path, baseUrl.endsWith('/') ? baseUrl : baseUrl + '/'), options);
}

const live = await get('health/live');
assert.equal(live.status, 200, 'liveness endpoint should return 200');
const livePayload = await live.json();
assert.equal(livePayload.status, 'ok');

const ready = await get('health/ready');
assert.equal(ready.status, 200, 'readiness endpoint should return 200 when PostgreSQL and Redis are available');

const currenciesResponse = await get('global-markets/currencies?locale=te-IN');
assert.equal(currenciesResponse.status, 200);
const currencies = await currenciesResponse.json();
assert.ok(currencies.currencies.some((item) => item.code === 'INR'));
assert.ok(currencies.currencies.some((item) => item.code === 'USD'));

// Verify the exact native contract already consumed by apps/mobile/App.tsx.
const nativeEmail = `native-smoke-${Date.now()}@example.test`;
const nativeHeaders = {
  'content-type': 'application/json',
  'x-useme-client': 'mobile'
};
const nativeRegister = await get('auth/native/register', {
  method: 'POST',
  headers: nativeHeaders,
  body: JSON.stringify({
    email: nativeEmail,
    displayName: 'Native Contract Smoke',
    password,
    role: 'customer',
    termsAccepted: true,
    privacyAccepted: true,
    communityGuidelinesAccepted: true
  })
});
assert.equal(nativeRegister.status, 201);
assert.equal(nativeRegister.headers.get('cache-control'), 'no-store');
assert.equal(nativeRegister.headers.get('pragma'), 'no-cache');
const nativeRegistered = await nativeRegister.json();
assert.equal(nativeRegistered.user.email, nativeEmail);
assert.ok(nativeRegistered.tokens.accessToken);
assert.ok(nativeRegistered.tokens.refreshToken);
assert.equal(nativeRegistered.tokens.tokenType, 'Bearer');
assert.ok(nativeRegistered.tokens.accessExpiresAt);
assert.ok(nativeRegistered.tokens.refreshExpiresAt);
const nativeRefreshLifetimeMs = Date.parse(nativeRegistered.tokens.refreshExpiresAt) - Date.now();
assert.ok(nativeRefreshLifetimeMs > 29 * 24 * 60 * 60_000 && nativeRefreshLifetimeMs <= 30 * 24 * 60 * 60_000);

const webNativeRefresh = await get('auth/native/refresh', {
  method: 'POST',
  headers,
  body: JSON.stringify({ refreshToken: nativeRegistered.tokens.refreshToken })
});
assert.equal(webNativeRefresh.status, 403);

const nativeProfile = await get('me', {
  headers: { ...nativeHeaders, authorization: `Bearer ${nativeRegistered.tokens.accessToken}` }
});
assert.equal(nativeProfile.status, 200);

const nativeRefresh = await get('auth/native/refresh', {
  method: 'POST',
  headers: nativeHeaders,
  body: JSON.stringify({ refreshToken: nativeRegistered.tokens.refreshToken })
});
assert.equal(nativeRefresh.status, 200);
assert.equal(nativeRefresh.headers.get('cache-control'), 'no-store');
const nativeRotated = await nativeRefresh.json();
assert.ok(nativeRotated.tokens.accessToken);
assert.ok(nativeRotated.tokens.refreshToken);
assert.notEqual(nativeRotated.tokens.refreshToken, nativeRegistered.tokens.refreshToken);

const nativeReplay = await get('auth/native/refresh', {
  method: 'POST',
  headers: nativeHeaders,
  body: JSON.stringify({ refreshToken: nativeRegistered.tokens.refreshToken })
});
assert.equal(nativeReplay.status, 401);

const nativeReplayAccess = await get('me', {
  headers: { ...nativeHeaders, authorization: `Bearer ${nativeRotated.tokens.accessToken}` }
});
assert.equal(nativeReplayAccess.status, 401);

const nativeRelogin = await get('auth/native/login', {
  method: 'POST',
  headers: nativeHeaders,
  body: JSON.stringify({ email: nativeEmail, password })
});
assert.equal(nativeRelogin.status, 200);
assert.equal(nativeRelogin.headers.get('cache-control'), 'no-store');
assert.equal(nativeRelogin.headers.get('pragma'), 'no-cache');
const nativeLoginPayload = await nativeRelogin.json();
assert.ok(nativeLoginPayload.tokens.accessToken);
assert.ok(nativeLoginPayload.tokens.refreshToken);

const nativeAuthHeaders = {
  ...nativeHeaders,
  authorization: `Bearer ${nativeLoginPayload.tokens.accessToken}`
};
const addWorkerCapability = await get('me/roles', {
  method: 'POST',
  headers: nativeAuthHeaders,
  body: JSON.stringify({ role: 'worker' })
});
assert.equal(addWorkerCapability.status, 201);
assert.ok((await addWorkerCapability.json()).user.roles.includes('worker'));

const switchWorkerRole = await get('me/active-role', {
  method: 'POST',
  headers: nativeAuthHeaders,
  body: JSON.stringify({ role: 'worker' })
});
assert.equal(switchWorkerRole.status, 201);
assert.equal((await switchWorkerRole.json()).user.activeRole, 'worker');

const mobileCategories = await get('marketplace/categories');
assert.equal(mobileCategories.status, 200);
const mobileCategoryList = await mobileCategories.json();
assert.ok(Array.isArray(mobileCategoryList.categories));
assert.ok(mobileCategoryList.categories.every((item) => typeof item.availabilityStatus === 'string'));
const workerCategory = mobileCategoryList.categories.find((item) => item.parentId && item.availabilityStatus === 'AVAILABLE');
assert.ok(workerCategory, 'mobile marketplace alias should expose a flat bookable child category');

const saveMobileWorkerProfile = await get('worker/profile', {
  method: 'PUT',
  headers: nativeAuthHeaders,
  body: JSON.stringify({
    headline: 'Independent home-services professional',
    bio: 'Verified by the worker profile contract smoke test.',
    experienceYears: 3,
    categoryIds: [workerCategory.id]
  })
});
assert.equal(saveMobileWorkerProfile.status, 200);
const mobileWorkerProfile = await saveMobileWorkerProfile.json();
assert.equal(mobileWorkerProfile.profile.headline, 'Independent home-services professional');
assert.deepEqual(mobileWorkerProfile.profile.categoryIds, [workerCategory.id]);

const mobileWorkerOpportunities = await get('worker/opportunities', { headers: nativeAuthHeaders });
assert.equal(mobileWorkerOpportunities.status, 200);
const mobileOpportunityPayload = await mobileWorkerOpportunities.json();
assert.ok(Array.isArray(mobileOpportunityPayload.opportunities));
if (mobileOpportunityPayload.opportunities.length) {
  assert.equal(typeof mobileOpportunityPayload.opportunities[0].categoryName, 'string');
  assert.equal(typeof mobileOpportunityPayload.opportunities[0].offerCount, 'number');
}

const switchCustomerRole = await get('me/active-role', {
  method: 'POST',
  headers: nativeAuthHeaders,
  body: JSON.stringify({ role: 'customer' })
});
assert.equal(switchCustomerRole.status, 201);
assert.equal((await switchCustomerRole.json()).user.activeRole, 'customer');

// Business workspace: one account can own multiple businesses, while all
// read/write operations remain scoped to an explicit membership.
const addBusinessCapability = await get('me/roles', {
  method: 'POST',
  headers: nativeAuthHeaders,
  body: JSON.stringify({ role: 'business', businessName: 'USEME Primary Smoke Business' })
});
assert.equal(addBusinessCapability.status, 201);
assert.ok((await addBusinessCapability.json()).user.roles.includes('business'));

const businessList = await get('businesses', { headers: nativeAuthHeaders });
assert.equal(businessList.status, 200);
const listedBusinesses = await businessList.json();
assert.ok(listedBusinesses.businesses.some((item) => item.membershipRole === 'OWNER'));

const createSecondBusiness = await get('businesses', {
  method: 'POST',
  headers: nativeAuthHeaders,
  body: JSON.stringify({
    name: 'USEME Secondary Smoke Business',
    legalName: 'USEME Secondary Smoke Business Private Limited',
    registrationCountry: 'IN',
    email: 'business-smoke@example.test',
    phoneE164: '+919876543210'
  })
});
assert.equal(createSecondBusiness.status, 201);
const secondBusiness = await createSecondBusiness.json();
assert.equal(secondBusiness.membershipRole, 'OWNER');
assert.equal(secondBusiness.business.name, 'USEME Secondary Smoke Business');

const businessDetail = await get(`businesses/${secondBusiness.business.id}`, { headers: nativeAuthHeaders });
assert.equal(businessDetail.status, 200);
assert.equal((await businessDetail.json()).business.membershipRole, 'OWNER');

const updateBusiness = await get(`businesses/${secondBusiness.business.id}`, {
  method: 'PATCH',
  headers: nativeAuthHeaders,
  body: JSON.stringify({ name: 'USEME Updated Smoke Business', legalName: 'USEME Updated Legal Name' })
});
assert.equal(updateBusiness.status, 200);
assert.equal((await updateBusiness.json()).business.name, 'USEME Updated Smoke Business');

const switchBackToCustomer = await get('me/active-role', {
  method: 'POST',
  headers: nativeAuthHeaders,
  body: JSON.stringify({ role: 'customer' })
});
assert.equal(switchBackToCustomer.status, 201);
assert.equal((await switchBackToCustomer.json()).user.activeRole, 'customer');

const concurrentRefreshResponses = await Promise.all([
  get('auth/native/refresh', {
    method: 'POST',
    headers: nativeHeaders,
    body: JSON.stringify({ refreshToken: nativeLoginPayload.tokens.refreshToken })
  }),
  get('auth/native/refresh', {
    method: 'POST',
    headers: nativeHeaders,
    body: JSON.stringify({ refreshToken: nativeLoginPayload.tokens.refreshToken })
  })
]);
assert.deepEqual(concurrentRefreshResponses.map((response) => response.status).sort(), [200, 401]);
const concurrentWinnerResponse = concurrentRefreshResponses.find((response) => response.status === 200);
assert.ok(concurrentWinnerResponse);
const concurrentWinner = await concurrentWinnerResponse.json();
const concurrentWinnerAccess = await get('me', {
  headers: { ...nativeHeaders, authorization: `Bearer ${concurrentWinner.tokens.accessToken}` }
});
assert.equal(concurrentWinnerAccess.status, 401, 'detected concurrent token reuse must revoke the winning session');

const nativeLogoutLogin = await get('auth/native/login', {
  method: 'POST',
  headers: nativeHeaders,
  body: JSON.stringify({ email: nativeEmail, password })
});
assert.equal(nativeLogoutLogin.status, 200);
const nativeLogoutCredentials = await nativeLogoutLogin.json();
const nativeLogout = await get('auth/native/logout', {
  method: 'POST',
  headers: { ...nativeHeaders, authorization: `Bearer ${nativeLogoutCredentials.tokens.accessToken}` }
});
assert.equal(nativeLogout.status, 200);
const nativeAccessAfterLogout = await get('me', {
  headers: { ...nativeHeaders, authorization: `Bearer ${nativeLogoutCredentials.tokens.accessToken}` }
});
assert.equal(nativeAccessAfterLogout.status, 401);
const nativeRefreshAfterLogout = await get('auth/native/refresh', {
  method: 'POST',
  headers: nativeHeaders,
  body: JSON.stringify({ refreshToken: nativeLogoutCredentials.tokens.refreshToken })
});
assert.equal(nativeRefreshAfterLogout.status, 401);

const registerResponse = await get('auth/register', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    email,
    displayName: 'Production Smoke Test',
    password,
    role: 'worker',
    termsAccepted: true,
    privacyAccepted: true,
    communityGuidelinesAccepted: true
  })
});
assert.equal(registerResponse.status, 201);
assert.equal(registerResponse.headers.get('cache-control'), 'no-store');
assert.equal(registerResponse.headers.get('pragma'), 'no-cache');
const cookie = registerResponse.headers.get('set-cookie');
assert.ok(cookie?.includes('useme_session='));
assert.ok(cookie.includes('HttpOnly'));
assert.ok(cookie.includes('SameSite=Lax'));
const registered = await registerResponse.json();
assert.equal(registered.user.email, email);
assert.deepEqual(registered.user.roles.sort(), ['customer','worker']);

const me = await get('me', { headers: { cookie } });
assert.equal(me.status, 200);
const mePayload = await me.json();
assert.equal(mePayload.user.id, registered.user.id);

const roleSwitch = await get('me/role', {
  method: 'PATCH',
  headers: { ...headers, cookie },
  body: JSON.stringify({ role: 'customer' })
});
assert.equal(roleSwitch.status, 200);
assert.equal((await roleSwitch.json()).user.activeRole, 'customer');
const switchBack = await get('me/role', {
  method: 'PATCH',
  headers: { ...headers, cookie },
  body: JSON.stringify({ role: 'worker' })
});
assert.equal(switchBack.status, 200);

const mobileLogin = await get('auth/login', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-useme-client': 'mobile' },
  body: JSON.stringify({ email, password })
});
assert.equal(mobileLogin.status, 200);
assert.equal(mobileLogin.headers.get('cache-control'), 'no-store');
assert.equal(mobileLogin.headers.get('pragma'), 'no-cache');
const initialMobileCredentials = await mobileLogin.json();
assert.ok(initialMobileCredentials.accessToken);
assert.ok(initialMobileCredentials.refreshToken);
assert.ok(initialMobileCredentials.refreshExpiresAt);

const webRefreshRejected = await get('auth/refresh', {
  method: 'POST',
  headers,
  body: JSON.stringify({ refreshToken: initialMobileCredentials.refreshToken })
});
assert.equal(webRefreshRejected.status, 403);

const firstRefresh = await get('auth/refresh', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-useme-client': 'mobile' },
  body: JSON.stringify({ refreshToken: initialMobileCredentials.refreshToken })
});
assert.equal(firstRefresh.status, 200);
assert.equal(firstRefresh.headers.get('cache-control'), 'no-store');
assert.equal(firstRefresh.headers.get('pragma'), 'no-cache');
const rotatedMobileCredentials = await firstRefresh.json();
assert.ok(rotatedMobileCredentials.accessToken);
assert.ok(rotatedMobileCredentials.refreshToken);
assert.notEqual(rotatedMobileCredentials.refreshToken, initialMobileCredentials.refreshToken);

const oldAccessRejected = await get('me', {
  headers: {
    'x-useme-client': 'mobile',
    authorization: `Bearer ${initialMobileCredentials.accessToken}`
  }
});
assert.equal(oldAccessRejected.status, 401);

const replayedRefresh = await get('auth/refresh', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-useme-client': 'mobile' },
  body: JSON.stringify({ refreshToken: initialMobileCredentials.refreshToken })
});
assert.equal(replayedRefresh.status, 401);

const replayRevokedAccess = await get('me', {
  headers: {
    'x-useme-client': 'mobile',
    authorization: `Bearer ${rotatedMobileCredentials.accessToken}`
  }
});
assert.equal(replayRevokedAccess.status, 401);

const mobileRelogin = await get('auth/login', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-useme-client': 'mobile' },
  body: JSON.stringify({ email, password })
});
assert.equal(mobileRelogin.status, 200);
const mobileCredentials = await mobileRelogin.json();
assert.ok(mobileCredentials.accessToken);
assert.ok(mobileCredentials.refreshToken);
const mobileHeaders = {
  'content-type': 'application/json',
  'x-useme-client': 'mobile',
  authorization: `Bearer ${mobileCredentials.accessToken}`
};
const sessionList = await get('me/sessions', { headers: mobileHeaders });
assert.equal(sessionList.status, 200);
const sessions = await sessionList.json();
assert.ok(sessions.sessions.length >= 2);
const otherSession = sessions.sessions.find((item) => !item.isCurrent);
assert.ok(otherSession);
const revokeOther = await get(`me/sessions/${otherSession.id}/revoke`, {
  method: 'POST',
  headers: mobileHeaders
});
assert.equal(revokeOther.status, 201);
const revokedSession = await get('auth/me', { headers: { cookie } });
assert.equal(revokedSession.status, 401);

const defaultPreferences = await get('me/preferences', { headers: mobileHeaders });
assert.equal(defaultPreferences.status, 200);
const prefPayload = await defaultPreferences.json();
assert.equal(prefPayload.preferences.currency, 'INR');

const updatePreferences = await get('me/preferences', {
  method: 'PATCH',
  headers: mobileHeaders,
  body: JSON.stringify({
    locale: 'te-IN',
    currency: 'INR',
    languageProfile: {
      display: 'te-IN',
      reading: 'te-IN',
      speaking: 'te-IN'
    }
  })
});
assert.equal(updatePreferences.status, 200);
const updated = await updatePreferences.json();
assert.equal(updated.preferences.locale, 'te-IN');
assert.equal(updated.preferences.languageProfile.display, 'te-IN');


const categories = await get('services/categories');
assert.equal(categories.status, 200);
const categoryPayload = await categories.json();
assert.ok(Array.isArray(categoryPayload.categories));
function flatten(items) {
  return items.flatMap((item) => [item, ...flatten(item.children || [])]);
}
const bookableCategory = flatten(categoryPayload.categories)
  .find((item) => item.launchStatus === 'AVAILABLE' && (!item.children || item.children.length === 0));
assert.ok(bookableCategory, 'service catalogue should contain at least one bookable service');

const workerSkill = await get('workers/me/skills', { headers: mobileHeaders });
assert.equal(workerSkill.status, 200);

const customerEmail = `customer-${Date.now()}@example.test`;
const customerRegister = await get('auth/register', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    email: customerEmail,
    displayName: 'Booking Smoke Customer',
    password,
    termsAccepted: true,
    privacyAccepted: true,
    communityGuidelinesAccepted: true
  })
});
assert.equal(customerRegister.status, 201);
const customerCookie = customerRegister.headers.get('set-cookie');
assert.ok(customerCookie?.includes('useme_session='));

const passwordChange = await get('me/password', {
  method: 'PATCH',
  headers: { ...headers, cookie: customerCookie },
  body: JSON.stringify({
    currentPassword: password,
    newPassword: 'Another-safe-useme-smoke-password-2027'
  })
});
assert.equal(passwordChange.status, 200);
const oldPasswordLogin = await get('auth/login', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-useme-client': 'mobile' },
  body: JSON.stringify({ email: customerEmail, password })
});
assert.equal(oldPasswordLogin.status, 401);
const newPasswordLogin = await get('auth/login', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-useme-client': 'mobile' },
  body: JSON.stringify({ email: customerEmail, password: 'Another-safe-useme-smoke-password-2027' })
});
assert.equal(newPasswordLogin.status, 200);

const bookingAddress = 'Smoke Test Street 123, Vijayawada';
const addSkill = await get('workers/me/skills', {
  method: 'POST',
  headers: mobileHeaders,
  body: JSON.stringify({ categoryId: bookableCategory.id, proficiency: 'BASIC' })
});
assert.equal(addSkill.status, 201);

const bookingCreate = await get('bookings', {
  method: 'POST',
  headers: { ...headers, cookie: customerCookie },
  body: JSON.stringify({
    categoryId: bookableCategory.id,
    title: 'Production smoke test repair',
    description: 'A test request used to verify the complete booking flow.',
    serviceAddress: bookingAddress,
    urgency: 'NORMAL'
  })
});
assert.equal(bookingCreate.status, 201);
const createdBooking = await bookingCreate.json();
const bookingId = createdBooking.booking.id;

const opportunitiesResponse = await get('bookings/opportunities', { headers: mobileHeaders });
assert.equal(opportunitiesResponse.status, 200);
const opportunities = await opportunitiesResponse.json();
assert.ok(opportunities.opportunities.some((item) => item.id === bookingId));
assert.equal(JSON.stringify(opportunities).includes(bookingAddress), false, 'unassigned worker discovery must never reveal the exact address');

const mismatchedCurrencyQuote = await get(`bookings/${bookingId}/offers`, {
  method: 'POST',
  headers: mobileHeaders,
  body: JSON.stringify({
    currency: 'USD',
    lineItems: [{ itemType: 'LABOUR', description: 'Wrong currency', amountMinor: 1000, currency: 'USD' }]
  })
});
assert.equal(mismatchedCurrencyQuote.status, 400, 'quote currency must match the booking currency');

const quote = await get(`bookings/${bookingId}/offers`, {
  method: 'POST',
  headers: mobileHeaders,
  body: JSON.stringify({
    currency: 'INR',
    message: 'Itemised test quotation',
    estimatedMinMinutes: 30,
    estimatedMaxMinutes: 60,
    lineItems: [
      { itemType: 'LABOUR', description: 'Inspection and labour', amountMinor: 120000, currency: 'INR' },
      { itemType: 'PARTS', description: 'Replacement part', amountMinor: 45000, currency: 'INR' }
    ]
  })
});
assert.equal(quote.status, 201);
const quotePayload = await quote.json();
assert.equal(quotePayload.offer.amountMinor, '165000');

const customerDetail = await get(`bookings/${bookingId}`, { headers: { cookie: customerCookie } });
assert.equal(customerDetail.status, 200);
const customerBooking = await customerDetail.json();
assert.equal(customerBooking.booking.serviceAddress, bookingAddress);
assert.equal(customerBooking.booking.offers.length, 1);

const accept = await get(`bookings/${bookingId}/select-offer`, {
  method: 'POST',
  headers: { ...headers, cookie: customerCookie },
  body: JSON.stringify({ offerId: quotePayload.offer.id })
});
assert.equal(accept.status, 201);
const assigned = await accept.json();
assert.equal(assigned.selection.status, 'CONFIRMED');

for (const nextStatus of ['EN_ROUTE', 'ARRIVED', 'IN_PROGRESS', 'COMPLETED']) {
  const update = await get(`bookings/${bookingId}/status`, {
    method: 'PATCH',
    headers: mobileHeaders,
    body: JSON.stringify({ nextStatus, note: 'Production smoke workflow.' })
  });
  assert.equal(update.status, 200, `worker transition to ${nextStatus} should succeed`);
}
const finalBooking = await get(`bookings/${bookingId}`, { headers: mobileHeaders });
assert.equal(finalBooking.status, 200);
const finalPayload = await finalBooking.json();
assert.equal(finalPayload.booking.status, 'COMPLETED');
assert.equal(finalPayload.booking.serviceAddress, bookingAddress);

const logout = await get('auth/logout', {
  method: 'POST',
  headers: mobileHeaders
});
assert.equal(logout.status, 200);
const afterLogout = await get('me', { headers: mobileHeaders });
assert.equal(afterLogout.status, 401);
const refreshAfterLogout = await get('auth/refresh', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-useme-client': 'mobile' },
  body: JSON.stringify({ refreshToken: mobileCredentials.refreshToken })
});
assert.equal(refreshAfterLogout.status, 401);

console.log('Production API smoke test passed: health, native refresh rotation/replay revocation, signup/session, preferences, skills, address-safe discovery, itemised quote, selection, job lifecycle and logout.');
