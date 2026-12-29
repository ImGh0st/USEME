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
      const setCookie = response.headers.get('set-cookie'); if (setCookie) cookie = setCookie.split(';')[0];
      const payload = await response.json().catch(() => ({}));
      if (status !== undefined) assert.equal(response.status, status, JSON.stringify(payload));
      return { response, payload };
    },
  };
}
async function setup(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'useme-ops-test-'));
  const app = createApp({ dbPath: path.join(root, 'ops.sqlite'), uploadDir: path.join(root, 'uploads'), nodeEnv: 'test', cookieSecure: false,
    sensitiveDataKey: 'test-only-sensitive-key-2026-platform-operations', bootstrapAdminEmail: 'ops@example.test', bootstrapAdminPassword: 'VeryStrongOpsPassword!2026' });
  t.after(async () => { await new Promise((resolve) => app.server.close(resolve)); app.db.close(); rmSync(root,{recursive:true,force:true}); });
  await new Promise((resolve) => app.server.listen(0,'127.0.0.1',resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  const admin = client(baseUrl);
  await admin.request('/api/auth/login',{method:'POST',status:200,body:{email:'ops@example.test',password:'VeryStrongOpsPassword!2026'}});
  return { app, baseUrl, admin, client: ( ) => client(baseUrl) };
}
async function register(account, email, role='customer') {
  return (await account.request('/api/auth/register',{method:'POST',status:201,body:{email,displayName:email.split('@')[0],password:'LongEnoughPassword!55',role,businessName:role==='business'?'Example Partner Ltd':undefined}})).payload.user;
}

test('partner, verification and support controls require review, authorization and participant access', async (t) => {
  const { admin, client: newClient } = await setup(t);
  const business = newClient(); const customer = newClient(); const stranger = newClient();
  const bizUser = await register(business,'agency@example.test','business');
  const customerUser = await register(customer,'help@example.test');
  await register(stranger,'other@example.test');

  const applied = await business.request('/api/partners/apply',{method:'POST',status:202,body:{partnerType:'WORKSHOP',displayName:'Trusted Auto Workshop',registrationType:'GST registration',regionCode:'IN-AP',description:'Automotive repair and maintenance partner.',divisions:['AUTOMOTIVE']}});
  assert.equal(applied.payload.partner.status,'PENDING_REVIEW');
  assert.equal((await customer.request('/api/partners?division=AUTOMOTIVE')).payload.partners.length,0);
  const pid=applied.payload.partner.id;
  const verified = await admin.request(`/api/admin/partners/${pid}`,{method:'PATCH',status:200,body:{status:'VERIFIED',reviewNote:'Registration documents reviewed by platform compliance.'}});
  assert.equal(verified.payload.partner.authorizationConfirmed,false);
  const activationBlocked = await admin.request(`/api/admin/partners/${pid}`,{method:'PATCH',body:{status:'ACTIVE',authorizationConfirmed:false,reviewNote:'Service contract and authority review completed.'}});
  assert.equal(activationBlocked.response.status,400);
  await admin.request(`/api/admin/partners/${pid}`,{method:'PATCH',status:200,body:{status:'ACTIVE',authorizationConfirmed:true,reviewNote:'Executed agreement and operating authorization checked.'}});
  assert.equal((await customer.request('/api/partners?division=AUTOMOTIVE')).payload.partners.length,1);

  const missingEvidence = await customer.request('/api/trust/verifications',{method:'POST',status:202,body:{subjectType:'USER',verificationType:'IDENTITY'}});
  const noEvidence = await admin.request(`/api/admin/verifications/${missingEvidence.payload.verification.id}`,{method:'PATCH',body:{status:'VERIFIED',evidenceChecked:true,reviewNote:'Checked the uploaded identity evidence.'}});
  assert.equal(noEvidence.response.status,400,'identity cannot be verified without a vault reference');
  const verification = await customer.request('/api/trust/verifications',{method:'POST',status:202,body:{subjectType:'USER',verificationType:'IDENTITY',evidenceReference:'vault://secure-vault/identity/evidence-12345'}});
  const vid=verification.payload.verification.id;
  await admin.request(`/api/admin/verifications/${vid}`,{method:'PATCH',status:200,body:{status:'VERIFIED',evidenceChecked:true,reviewNote:'Identity document evidence checked through authorized process.'}});
  assert.equal((await customer.request('/api/trust/verifications/me')).payload.verifications[0].status,'VERIFIED');

  const createdCase=await customer.request('/api/support/cases',{method:'POST',status:201,body:{divisionCode:'AUTOMOTIVE',caseType:'SERVICE_QUALITY',subject:'Repair follow-up',description:'The repair noise returned after two days.'}});
  const caseId=createdCase.payload.supportCase.id;
  const denied=await stranger.request(`/api/support/cases/${caseId}/messages`,{method:'POST',body:{body:'I should not access this.'}});
  assert.equal(denied.response.status,403);
  await customer.request(`/api/support/cases/${caseId}/messages`,{method:'POST',status:201,body:{body:'I have attached the service invoice.'}});
  await admin.request(`/api/admin/support/cases/${caseId}/messages`,{method:'POST',status:201,body:{body:'Internal triage note for staff.',internal:true}});
  const userCases=await customer.request('/api/support/cases');
  assert.equal(userCases.payload.supportCases[0].messages.length,1,'internal staff message is hidden from requester');
  assert.match(userCases.payload.supportCases[0].description,/noise returned/);
  await admin.request(`/api/admin/support/cases/${caseId}`,{method:'PATCH',status:200,body:{status:'RESOLVED',resolutionSummary:'Provider contacted and follow-up inspection arranged.'}});
  assert.equal((await customer.request('/api/support/cases')).payload.supportCases[0].status,'RESOLVED');
  assert.ok(bizUser.id && customerUser.id);
});

test('safety, consent and privacy requests keep sensitive text encrypted and deletion under human review', async (t) => {
  const { app, admin, client: newClient } = await setup(t);
  const worker=newClient(); const intruder=newClient();
  const workerUser=await register(worker,'safetyworker@example.test','worker');
  await register(intruder,'intruder@example.test');
  const incident=await worker.request('/api/safety/incidents',{method:'POST',status:201,body:{divisionCode:'POOL_PASSENGER',incidentType:'ROAD_ACCIDENT',severity:'HIGH',occurredAt:new Date().toISOString(),details:'I was hit near the junction; my wrist hurts.',location:'A private location near the city junction.',immediateAssistanceRequested:true}});
  const incidentId=incident.payload.incident.id;
  const stored=app.db.prepare('SELECT details_encrypted,location_encrypted FROM safety_incidents WHERE id=?').get(incidentId);
  assert.ok(stored.details_encrypted.startsWith('enc:v1:'));
  assert.ok(!stored.details_encrypted.includes('my wrist hurts'));
  assert.equal((await worker.request('/api/safety/incidents')).payload.incidents[0].status,'REPORTED');
  assert.equal((await intruder.request(`/api/admin/safety/incidents/${incidentId}`)).response.status,403);
  const detail=await admin.request(`/api/admin/safety/incidents/${incidentId}`);
  assert.match(detail.payload.incident.details,/my wrist hurts/);
  await admin.request(`/api/admin/safety/incidents/${incidentId}`,{method:'PATCH',status:200,body:{status:'ACKNOWLEDGED',note:'Safety operator acknowledged report and began contact workflow.'}});

  await worker.request('/api/privacy/consents/LOCATION_SHARING',{method:'PUT',status:200,body:{granted:true,noticeVersion:'2026-12'}});
  await worker.request('/api/privacy/consents/LOCATION_SHARING',{method:'PUT',status:200,body:{granted:false,noticeVersion:'2026-12'}});
  assert.equal((await worker.request('/api/privacy/consents')).payload.consents.find(x=>x.purposeCode==='LOCATION_SHARING').granted,false);
  const exportData=await worker.request('/api/privacy/export');
  assert.equal(exportData.payload.scope,'CORE_ACCOUNT_EXPORT');
  assert.ok(exportData.payload.excluded.includes('Raw identity documents and vault files'));
  const request=await worker.request('/api/privacy/requests',{method:'POST',status:202,body:{requestType:'ACCOUNT_DELETION',reason:'I want to close this account.'}});
  const reqId=request.payload.privacyRequest.id;
  const onHold=await admin.request(`/api/admin/privacy/requests/${reqId}`,{method:'PATCH',status:200,body:{status:'ON_HOLD_LEGAL_RETENTION',resolutionNote:'Pending assessment of statutory financial and dispute retention rules.'}});
  assert.equal(onHold.payload.privacyRequest.status,'ON_HOLD_LEGAL_RETENTION');
  const premature=await admin.request(`/api/admin/privacy/requests/${reqId}`,{method:'PATCH',body:{status:'FULFILLED',resolutionNote:'Deleted all account data.'}});
  assert.equal(premature.response.status,400,'deletion cannot be marked complete without an erasure job');
  assert.ok(workerUser.id);
});

test('warranty aftercare enforces completed booking, claimant ownership and admin resolution', async (t) => {
  const { app, admin, client: newClient }=await setup(t);
  const customer=newClient(); const worker=newClient(); const stranger=newClient();
  const c=await register(customer,'warrantycustomer@example.test');
  const w=await register(worker,'warrantyworker@example.test','worker');
  await register(stranger,'warrantystranger@example.test');
  const category=(await customer.request('/api/marketplace/categories')).payload.categories[0];
  const ts=new Date().toISOString(); const bookingId=crypto.randomUUID();
  app.db.prepare(`INSERT INTO bookings(id,customer_user_id,worker_user_id,category_id,title,description,service_address,status,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,'COMPLETED',?,?)`).run(bookingId,c.id,w.id,category.id,'Completed appliance repair','Replaced appliance component.','Vijayawada',ts,ts);
  const issued=await worker.request('/api/warranties',{method:'POST',status:201,body:{bookingId,title:'30-day workmanship warranty',terms:'Covers workmanship on the described repair. Excludes unrelated faults and physical damage.',durationDays:30}});
  const warrantyId=issued.payload.warranty.id;
  assert.equal(issued.payload.warranty.status,'ACTIVE');
  const claim=await customer.request(`/api/warranties/${warrantyId}/claims`,{method:'POST',status:201,body:{description:'The repaired component has become loose again.'}});
  const claimId=claim.payload.claim.id;
  const strangerClaim=await stranger.request(`/api/warranties/${warrantyId}/claims`,{method:'POST',body:{description:'Not my repair.'}});
  assert.equal(strangerClaim.response.status,403);
  await worker.request(`/api/warranty-claims/${claimId}/provider-response`,{method:'POST',status:200,body:{response:'I can inspect the original repair under the workmanship warranty.'}});
  await admin.request(`/api/admin/warranty-claims/${claimId}`,{method:'PATCH',status:200,body:{status:'RESOLVED',resolutionNote:'Follow-up inspection completed and the original repair adjusted.'}});
  const final=await admin.request('/api/admin/warranty-claims');
  assert.equal(final.payload.claims[0].status,'RESOLVED');
});

test('ledger is balanced, immutable and idempotent; analytics avoids fabricated cash totals', async (t) => {
  const { admin, client: newClient }=await setup(t);
  const provider=newClient(); const providerUser=await register(provider,'ledgerprovider@example.test','worker');
  const body={idempotencyKey:'provider-payment-event-2026-0001',sourceType:'PAYMENT_CAPTURE',externalReference:'razorpay:pay_123456789',currency:'INR',description:'External gateway payment allocation record',entries:[
    {accountCode:'PAYMENT_CLEARING',direction:'DEBIT',amountPaise:100000},
    {accountCode:'PROVIDER_PAYABLE',direction:'CREDIT',amountPaise:90000,userId:providerUser.id},
    {accountCode:'PLATFORM_REVENUE',direction:'CREDIT',amountPaise:10000},
  ]};
  const unbalanced=await admin.request('/api/admin/ledger/journals',{method:'POST',body:{...body,entries:body.entries.slice(0,2)}});
  assert.equal(unbalanced.response.status,400);
  const recorded=await admin.request('/api/admin/ledger/journals',{method:'POST',status:201,body});
  assert.equal(recorded.payload.journal.accountingRecordOnly,true);
  assert.equal(recorded.payload.journal.paymentProcessed,false);
  const duplicate=await admin.request('/api/admin/ledger/journals',{method:'POST',status:201,body});
  assert.equal(duplicate.payload.journal.duplicate,true);
  const mismatchedReplay=await admin.request('/api/admin/ledger/journals',{method:'POST',body:{...body,description:'Different payload under the same idempotency key'}});
  assert.equal(mismatchedReplay.response.status,409);
  const newKeySameExternal=await admin.request('/api/admin/ledger/journals',{method:'POST',body:{...body,idempotencyKey:'provider-payment-event-2026-0002'}});
  assert.equal(newKeySameExternal.response.status,409);
  assert.equal((await provider.request('/api/me/ledger')).payload.entries.length,1);
  assert.equal((await admin.request('/api/admin/ledger/journals')).payload.journals.length,1);
  const analytics=await admin.request('/api/admin/analytics');
  assert.equal(analytics.response.status,200);
  assert.equal(analytics.payload.accounting.actualCashCollected,null);
  assert.match(analytics.payload.accounting.note,/Payment, settlement and payout facts are unavailable/);
});
