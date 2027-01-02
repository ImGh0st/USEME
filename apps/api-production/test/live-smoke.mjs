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

const nativeEmail = `native-${Date.now()}@example.test`;
const nativeHeaders = { 'content-type': 'application/json', 'x-useme-client': 'mobile' };
const nativeRegister = await get('auth/native/register', {
  method: 'POST',
  headers: nativeHeaders,
  body: JSON.stringify({ email: nativeEmail, displayName: 'Native Smoke User', password, role: 'customer', termsAccepted: true, privacyAccepted: true, communityGuidelinesAccepted: true })
});
assert.equal(nativeRegister.status, 201);
const nativeRegistered = await nativeRegister.json();
assert.ok(nativeRegistered.tokens.accessToken);
assert.ok(nativeRegistered.tokens.refreshToken);
const nativeAccess1 = nativeRegistered.tokens.accessToken;
const nativeRefresh1 = nativeRegistered.tokens.refreshToken;
const nativeBearer = { ...nativeHeaders, authorization: `Bearer ${nativeAccess1}` };
const nativeMe = await get('auth/me', { headers: nativeBearer });
assert.equal(nativeMe.status, 200);

// Google Routes is intentionally unconfigured in CI: prove that capability reporting is honest,
// location forwarding requires explicit consent, and a missing server key never triggers a provider call.
const mapsCapabilitiesResponse = await get('maps/capabilities', { headers: nativeBearer });
assert.equal(mapsCapabilitiesResponse.status, 200);
const mapsCapabilities = await mapsCapabilitiesResponse.json();
assert.equal(mapsCapabilities.configured, false);
assert.equal(mapsCapabilities.routeCalculation, false);
assert.equal(mapsCapabilities.liveGps, false);
assert.equal(mapsCapabilities.storesPreciseCoordinates, false);
const mapsRouteRequest = {
  originLat: 16.5062, originLng: 80.648,
  destinationLat: 16.52, destinationLng: 80.63,
  travelMode: 'DRIVE'
};
const mapsWithoutConsent = await get('maps/routes/compute', {
  method: 'POST', headers: nativeBearer,
  body: JSON.stringify({ ...mapsRouteRequest, consentToShareLocationWithGoogle: false })
});
assert.equal(mapsWithoutConsent.status, 400);
const mapsNoKey = await get('maps/routes/compute', {
  method: 'POST', headers: nativeBearer,
  body: JSON.stringify({ ...mapsRouteRequest, consentToShareLocationWithGoogle: true })
});
assert.equal(mapsNoKey.status, 503);

const addWorkerCapability = await get('me/roles', { method: 'POST', headers: nativeBearer, body: JSON.stringify({ role: 'worker' }) });
assert.equal(addWorkerCapability.status, 201);
const workerCapabilityUser = (await addWorkerCapability.json()).user;
assert.ok(workerCapabilityUser.roles.includes('worker'));
assert.ok(workerCapabilityUser.workerProfile);
const switchToWorker = await get('me/active-role', { method: 'POST', headers: nativeBearer, body: JSON.stringify({ role: 'worker' }) });
assert.equal(switchToWorker.status, 200);
assert.equal((await switchToWorker.json()).user.activeRole, 'worker');
const switchToCustomer = await get('me/active-role', { method: 'POST', headers: nativeBearer, body: JSON.stringify({ role: 'customer' }) });
assert.equal(switchToCustomer.status, 200);
assert.equal((await switchToCustomer.json()).user.activeRole, 'customer');
const rotation = await get('auth/native/refresh', { method: 'POST', headers: nativeHeaders, body: JSON.stringify({ refreshToken: nativeRefresh1 }) });
assert.equal(rotation.status, 200);
const rotatedTokens = (await rotation.json()).tokens;
assert.ok(rotatedTokens.accessToken && rotatedTokens.refreshToken);
assert.notEqual(rotatedTokens.accessToken, nativeAccess1);
assert.notEqual(rotatedTokens.refreshToken, nativeRefresh1);
const replay = await get('auth/native/refresh', { method: 'POST', headers: nativeHeaders, body: JSON.stringify({ refreshToken: nativeRefresh1 }) });
assert.equal(replay.status, 401);
const revokedNativeAccess = await get('auth/me', { headers: { ...nativeHeaders, authorization: `Bearer ${rotatedTokens.accessToken}` } });
assert.equal(revokedNativeAccess.status, 401);

const nativeLogin = await get('auth/native/login', {
  method: 'POST', headers: nativeHeaders, body: JSON.stringify({ email: nativeEmail, password })
});
assert.equal(nativeLogin.status, 200, 'native login should issue access and refresh credentials');
const nativeLoginTokens = (await nativeLogin.json()).tokens;
assert.ok(nativeLoginTokens.accessToken && nativeLoginTokens.refreshToken);

const businessBearer = {
  ...nativeHeaders,
  authorization: `Bearer ${nativeLoginTokens.accessToken}`
};
const addBusinessCapability = await get('me/roles', {
  method: 'POST',
  headers: businessBearer,
  body: JSON.stringify({ role: 'business', businessName: 'Smoke Test Workspace' })
});
assert.equal(addBusinessCapability.status, 201);
assert.ok((await addBusinessCapability.json()).user.roles.includes('business'));

const businessCreate = await get('businesses', {
  method: 'POST',
  headers: businessBearer,
  body: JSON.stringify({
    name: 'USEME Business Route Smoke',
    legalName: 'USEME Business Route Smoke Private Limited',
    registrationCountry: 'IN'
  })
});
assert.equal(businessCreate.status, 201);
const createdBusiness = (await businessCreate.json()).business;
assert.ok(createdBusiness.id);

const businessList = await get('businesses', { headers: businessBearer });
assert.equal(businessList.status, 200);
assert.ok((await businessList.json()).businesses.some((item) => item.id === createdBusiness.id && item.membershipRole === 'OWNER'));

const businessDetail = await get(`businesses/${createdBusiness.id}`, { headers: businessBearer });
assert.equal(businessDetail.status, 200);
assert.equal((await businessDetail.json()).business.id, createdBusiness.id);

const businessUpdate = await get(`businesses/${createdBusiness.id}`, {
  method: 'PATCH',
  headers: businessBearer,
  body: JSON.stringify({ name: 'USEME Business Route Smoke Updated' })
});
assert.equal(businessUpdate.status, 200);
assert.equal((await businessUpdate.json()).business.name, 'USEME Business Route Smoke Updated');

const nonBusinessEmail = `non-business-${Date.now()}@example.test`;
const nonBusinessRegister = await get('auth/register', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    email: nonBusinessEmail,
    displayName: 'Non Business Smoke User',
    password,
    termsAccepted: true,
    privacyAccepted: true,
    communityGuidelinesAccepted: true
  })
});
assert.equal(nonBusinessRegister.status, 201);
const nonBusinessCookie = nonBusinessRegister.headers.get('set-cookie');
const forbiddenBusinessList = await get('businesses', { headers: { cookie: nonBusinessCookie } });
assert.equal(forbiddenBusinessList.status, 403, 'accounts without business capability must not access the business workspace');

const nativeLogout = await get('auth/native/logout', {
  method: 'POST',
  headers: { ...nativeHeaders, authorization: `Bearer ${nativeLoginTokens.accessToken}` }
});
assert.equal(nativeLogout.status, 200, 'native logout should revoke the session');
const nativeAfterLogout = await get('auth/me', {
  headers: { ...nativeHeaders, authorization: `Bearer ${nativeLoginTokens.accessToken}` }
});
assert.equal(nativeAfterLogout.status, 401, 'logged-out native access token must be rejected');
const refreshAfterNativeLogout = await get('auth/native/refresh', {
  method: 'POST', headers: nativeHeaders, body: JSON.stringify({ refreshToken: nativeLoginTokens.refreshToken })
});
assert.equal(refreshAfterNativeLogout.status, 401, 'native logout must revoke refresh credentials');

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
const mobileCredentials = await mobileLogin.json();
assert.ok(mobileCredentials.accessToken);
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
const mobileCategoriesResponse = await get('marketplace/categories');
assert.equal(mobileCategoriesResponse.status, 200);
const mobileCategories = await mobileCategoriesResponse.json();
assert.ok(Array.isArray(mobileCategories.categories));
assert.ok(mobileCategories.categories.some((item) => item.parentId && item.availabilityStatus === 'AVAILABLE'));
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
const updateWorkerProfile = await get('worker/profile', {
  method: 'PUT',
  headers: mobileHeaders,
  body: JSON.stringify({ headline: 'Independent service professional', bio: 'Smoke-tested worker profile.', experienceYears: 2, categoryIds: [bookableCategory.id] })
});
assert.equal(updateWorkerProfile.status, 200);
const updatedWorkerProfile = (await updateWorkerProfile.json()).profile;
assert.deepEqual(updatedWorkerProfile.categoryIds, [bookableCategory.id]);

const invalidProfileUpdate = await get('worker/profile', {
  method: 'PUT',
  headers: mobileHeaders,
  body: JSON.stringify({ headline: 'Must not save', bio: 'Invalid service request should be atomic.', experienceYears: 2, categoryIds: ['00000000-0000-4000-8000-000000000000'] })
});
assert.equal(invalidProfileUpdate.status, 400, 'unavailable service category must be rejected');
const afterInvalidProfile = await get('auth/me', { headers: mobileHeaders });
assert.equal(afterInvalidProfile.status, 200);
assert.deepEqual((await afterInvalidProfile.json()).user.workerProfile.categoryIds, [bookableCategory.id], 'invalid category update must not erase previous skills');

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

const customerBookingListResponse = await get('bookings', { headers: { cookie: customerCookie } });
assert.equal(customerBookingListResponse.status, 200);
const customerListItem = (await customerBookingListResponse.json()).bookings.find((item) => item.id === bookingId);
assert.ok(customerListItem);
assert.equal(customerListItem.categoryName, bookableCategory.name);
assert.equal(customerListItem.relation, 'CUSTOMER');
assert.equal(customerListItem.serviceAddress, bookingAddress);

const opportunitiesResponse = await get('worker/opportunities', { headers: mobileHeaders });
assert.equal(opportunitiesResponse.status, 200);
const opportunities = await opportunitiesResponse.json();
assert.ok(opportunities.opportunities.some((item) => item.id === bookingId));
const mobileOpportunity = opportunities.opportunities.find((item) => item.id === bookingId);
assert.ok(mobileOpportunity);
assert.equal(mobileOpportunity.categoryName, bookableCategory.name);
assert.equal(mobileOpportunity.offerCount, 0);
assert.equal(JSON.stringify(opportunities).includes(bookingAddress), false, 'unassigned worker discovery must never reveal the exact address');

const rejectedCurrencyQuote = await get(`bookings/${bookingId}/offers`, {
  method: 'POST',
  headers: mobileHeaders,
  body: JSON.stringify({ currency: 'USD', lineItems: [{ itemType: 'LABOUR', description: 'Wrong currency', amountMinor: 1000, currency: 'USD' }] })
});
assert.equal(rejectedCurrencyQuote.status, 400, 'worker cannot change the booking transaction currency');

const quote = await get(`bookings/${bookingId}/offers`, {
  method: 'POST',
  headers: mobileHeaders,
  body: JSON.stringify({
    message: 'Itemised test quotation',
    estimatedMinMinutes: 30,
    estimatedMaxMinutes: 60,
    currency: 'INR',
    lineItems: [
      { itemType: 'LABOUR', description: 'Inspection and labour', amountMinor: 120000, currency: 'INR' },
      { itemType: 'PARTS', description: 'Replacement part', amountMinor: 45000, currency: 'INR' }
    ]
  })
});
assert.equal(quote.status, 201);
const refreshedOpportunitiesResponse = await get('worker/opportunities', { headers: mobileHeaders });
assert.equal(refreshedOpportunitiesResponse.status, 200);
const refreshedOpportunity = (await refreshedOpportunitiesResponse.json()).opportunities.find((item) => item.id === bookingId);
assert.equal(refreshedOpportunity.offerCount, 1);

const workerBookingListResponse = await get('bookings', { headers: mobileHeaders });
assert.equal(workerBookingListResponse.status, 200);
const workerListItem = (await workerBookingListResponse.json()).bookings.find((item) => item.id === bookingId);
assert.ok(workerListItem);
assert.equal(workerListItem.categoryName, bookableCategory.name);
assert.equal(workerListItem.relation, 'QUOTED');
assert.notEqual(workerListItem.serviceAddress, bookingAddress, 'quote-only worker must not receive exact address');
const quotePayload = await quote.json();
assert.equal(quotePayload.offer.amountMinor, '165000');
assert.equal(quotePayload.offer.currency, 'INR');

const customerDetail = await get(`bookings/${bookingId}`, { headers: { cookie: customerCookie } });
assert.equal(customerDetail.status, 200);
const customerBooking = await customerDetail.json();
assert.equal(customerBooking.booking.serviceAddress, bookingAddress);
assert.equal(customerBooking.booking.offers.length, 1);
assert.equal(customerBooking.booking.categoryName, bookableCategory.name);
assert.equal(customerBooking.booking.relation, 'CUSTOMER');
assert.equal(customerBooking.booking.workerUserId, null);
assert.equal(customerBooking.booking.offers[0].workerName, 'Production Smoke Test');

const accept = await get(`bookings/${bookingId}/select-offer`, {
  method: 'POST',
  headers: { ...headers, cookie: customerCookie },
  body: JSON.stringify({ offerId: quotePayload.offer.id })
});
assert.equal(accept.status, 201);
const assigned = await accept.json();
assert.equal(assigned.selection.status, 'CONFIRMED');

const assignedCustomerDetail = await get(`bookings/${bookingId}`, { headers: { cookie: customerCookie } });
assert.equal(assignedCustomerDetail.status, 200);
const assignedCustomerPayload = await assignedCustomerDetail.json();
assert.equal(assignedCustomerPayload.booking.relation, 'CUSTOMER');
assert.equal(assignedCustomerPayload.booking.workerUserId, assigned.selection.workerUserId);
assert.ok(assignedCustomerPayload.booking.workerName);
const customerPaymentsResponse = await get(`bookings/${bookingId}/payments`, { headers: { cookie: customerCookie } });
assert.equal(customerPaymentsResponse.status, 200);
const customerPayments = await customerPaymentsResponse.json();
assert.deepEqual(customerPayments.payments, []);
assert.equal(customerPayments.onlineCheckoutAvailable, false, 'checkout must remain hidden without provider API and webhook credentials');

const assignedWorkerBookingListResponse = await get('bookings', { headers: mobileHeaders });
assert.equal(assignedWorkerBookingListResponse.status, 200);
const assignedWorkerListItem = (await assignedWorkerBookingListResponse.json()).bookings.find((item) => item.id === bookingId);
assert.ok(assignedWorkerListItem);
assert.equal(assignedWorkerListItem.relation, 'WORKER');
assert.equal(assignedWorkerListItem.serviceAddress, bookingAddress);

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
assert.equal(finalPayload.booking.relation, 'WORKER');
assert.equal(finalPayload.booking.workerUserId, assigned.selection.workerUserId);

const logout = await get('auth/logout', {
  method: 'POST',
  headers: mobileHeaders
});
assert.equal(logout.status, 200);
const afterLogout = await get('me', { headers: mobileHeaders });
assert.equal(afterLogout.status, 401);

console.log('Production API smoke test passed: health, currency catalogue, signup/session, preferences, skills, address-safe discovery, itemised quote, selection, job lifecycle and logout.');
