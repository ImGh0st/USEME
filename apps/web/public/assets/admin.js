const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let user = null; let currentTab = 'overview'; let dataCache = {};
async function api(url, options = {}) {
  const headers = { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.method && options.method !== 'GET' ? { 'X-USEME-Client': 'web' } : {}), ...options.headers };
  const response = await fetch(url, { credentials: 'same-origin', ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
  return data;
}
function toast(message) { const el = $('#admin-toast'); el.textContent = message; el.classList.add('show'); clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove('show'), 3000); }
function showAlert(message) { $('#admin-alert').textContent = message; $('#admin-alert').classList.remove('hidden'); }
function clearAlert() { $('#admin-alert').classList.add('hidden'); }
function renderLogin() {
  $('#admin-panel').innerHTML = `<div class="admin-login"><div class="eyebrow muted-eyebrow">RESTRICTED ACCESS</div><h2>Administrator sign in</h2><p>Use the administrator account provisioned by your deployment operator. Admin access and sensitive actions are audited.</p><form id="admin-login-form"><label class="form-label">Email address</label><input name="email" class="form-input" type="email" required autocomplete="username"><label class="form-label">Password</label><input name="password" class="form-input" type="password" required autocomplete="current-password"><div id="admin-login-error" class="form-error hidden"></div><button class="button button-primary button-full">Sign in to admin</button></form></div>`;
}
function renderOverview(data) {
  const stats = [['Active accounts', data.users], ['Worker profiles', data.workers], ['Businesses', data.businesses], ['Open bookings', data.openBookings], ['Completed jobs', data.completedBookings], ['Pending checks', data.pendingVerifications], ['Active categories', data.categories]];
  return `<div class="admin-stats">${stats.map(([label, value]) => `<div class="admin-stat"><span>${label}</span><strong>${Number(value).toLocaleString('en-IN')}</strong></div>`).join('')}</div><div class="admin-panel-card"><h3>Recent service requests</h3>${data.recentBookings.length ? `<table class="data-table"><thead><tr><th>Request</th><th>Customer</th><th>Category</th><th>Status</th><th>Created</th></tr></thead><tbody>${data.recentBookings.map((b) => `<tr><td>${escapeHtml(b.title)}</td><td>${escapeHtml(b.customerName)}</td><td>${escapeHtml(b.categoryName)}</td><td>${escapeHtml(b.status)}</td><td>${new Date(b.createdAt).toLocaleDateString('en-IN')}</td></tr>`).join('')}</tbody></table>` : '<div class="panel-empty">No bookings have been posted yet.</div>'}</div>`;
}
function renderTable(headers, rows) { return `<table class="data-table"><thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows || ''}</tbody></table>`; }
function renderBookings(data) {
  const rows = data.bookings.map((b) => `<tr><td>${escapeHtml(b.title)}</td><td>${escapeHtml(b.customerName)}</td><td>${escapeHtml(b.workerName || 'Unassigned')}</td><td>${escapeHtml(b.categoryName)}</td><td>${escapeHtml(b.status)}</td><td>${escapeHtml(b.urgency)}</td></tr>`).join('');
  return `<div class="admin-panel-card"> <h3>Booking operations</h3>${data.bookings.length ? renderTable(['Request','Customer','Worker','Category','Status','Priority'], rows) : '<div class="panel-empty">No bookings yet.</div>'}</div>`;
}
function renderUsers(data) {
  const rows = data.users.map((u) => `<tr><td>${escapeHtml(u.displayName)}</td><td>${escapeHtml(u.email)}</td><td>${escapeHtml(u.roles || '')}</td><td>${escapeHtml(u.status)}</td><td>${new Date(u.createdAt).toLocaleDateString('en-IN')}</td></tr>`).join('');
  return `<div class="admin-panel-card"><h3>People and role capabilities</h3>${data.users.length ? renderTable(['Name','Email','Roles','Status','Joined'], rows) : '<div class="panel-empty">No accounts yet.</div>'}</div>`;
}
function renderReviews(data) {
  const rows = data.reviews.map((r) => `<tr><td>${escapeHtml(r.bookingTitle)}</td><td>${escapeHtml(r.reviewerName)}</td><td>${escapeHtml(r.revieweeName)}</td><td>${'★'.repeat(r.overallRating)} (${r.overallRating}/5)</td><td>${escapeHtml(r.comment || '—')}</td><td>${escapeHtml(r.status)}</td><td>${r.status === 'PUBLISHED' ? `<button class="text-button" data-review-toggle="${r.id}" data-status="HIDDEN">Hide</button>` : `<button class="text-button" data-review-toggle="${r.id}" data-status="PUBLISHED">Publish</button>`}</td></tr>`).join('');
  return `<div class="admin-panel-card"><h3>Two-sided marketplace reviews</h3>${data.reviews.length ? renderTable(['Booking','Reviewer','About','Rating','Comment','Status','Moderation'], rows) : '<div class="panel-empty">No reviews have been submitted yet.</div>'}</div>`;
}
function renderProtection(data) {
  const incidents = data.incidents.map((i) => `<tr><td>${escapeHtml(i.workerName)}</td><td>${escapeHtml(i.incidentType)}</td><td>${escapeHtml(i.occurredAt)}</td><td>${escapeHtml(i.description)}</td><td>${escapeHtml(i.status)}</td><td><button class="text-button" data-incident-status="${i.id}" data-next-status="SAFETY_REVIEW">Safety review</button><button class="text-button" data-incident-status="${i.id}" data-next-status="SUPPORT_CONTACTED">Contacted</button></td></tr>`).join('');
  const cases = data.supportCases.map((c) => `<tr><td>${escapeHtml(c.workerName)}</td><td>${escapeHtml(c.caseType)}</td><td>${escapeHtml(c.status)}</td><td><button class="text-button" data-worker-case="${c.id}" data-next-status="IN_PROGRESS">Assign</button><button class="text-button" data-worker-case="${c.id}" data-next-status="REFERRED_TO_INSURER">Refer to insurer</button></td></tr>`).join('');
  return `<div class="admin-panel-card"><h3>Work incidents</h3><p class="muted-note">Incident descriptions and location are encrypted at rest; decrypted details are shown only to authorized administrators. A USEME incident is not an insurance claim.</p>${incidents.length ? renderTable(['Worker','Incident','When','Description','Status','Action'], incidents) : '<div class="panel-empty">No work incidents reported.</div>'}</div><div class="admin-panel-card"><h3>Human support queue</h3>${cases.length ? renderTable(['Worker','Support type','Status','Action'], cases) : '<div class="panel-empty">No worker support cases.</div>'}</div>`;
}
function renderTravel(data) {
  const partners = data.partners.map((p) => `<tr><td>${escapeHtml(p.name)}</td><td>${escapeHtml(p.travelMode)}</td><td>${escapeHtml(p.status)}</td><td>${escapeHtml(p.statusNote)}</td><td><button class="text-button" data-partner-action="${escapeHtml(p.code)}" data-next-status="ACTIVE">Activate</button><button class="text-button" data-partner-action="${escapeHtml(p.code)}" data-next-status="SUSPENDED">Suspend</button></td></tr>`).join('');
  const agencies = data.agencies.map((a) => `<tr><td>${escapeHtml(a.agencyName)}</td><td>${escapeHtml(a.registrationType)}</td><td>${escapeHtml(a.licenseReference)}</td><td>${escapeHtml(a.verificationStatus)}</td><td>${escapeHtml(a.verificationNote)}</td><td><button class="text-button" data-agency-action="${a.id}" data-next-status="VERIFIED">Verify</button><button class="text-button" data-agency-action="${a.id}" data-next-status="REJECTED">Reject</button></td></tr>`).join('');
  const support = data.supportCases.map((c) => `<tr><td>${escapeHtml(c.requesterName)}</td><td>${escapeHtml(c.caseType)}</td><td>${escapeHtml(c.status)}</td><td>${escapeHtml(c.description)}</td><td><button class="text-button" data-travel-case="${c.id}" data-next-status="IN_REVIEW">Review</button><button class="text-button" data-travel-case="${c.id}" data-next-status="WAITING_FOR_PARTNER">Wait partner</button></td></tr>`).join('');
  return `<div class="admin-panel-card"><h3>Authorized ticketing partner registry</h3><p class="muted-note">Do not activate a partner without a written agreement, permission for the named integration channel, test credentials and compliance approval.</p>${partners.length ? renderTable(['Partner','Mode','Status','Review note','Action'], partners) : '<div class="panel-empty">No ticketing partners configured.</div>'}</div><div class="admin-panel-card"><h3>Travel agency review</h3>${agencies.length ? renderTable(['Agency','Registration type','Reference','Status','Decision note','Action'], agencies) : '<div class="panel-empty">No agency applications.</div>'}</div><div class="admin-panel-card"><h3>Travel support cases</h3>${support.length ? renderTable(['Customer','Case','Status','Description','Action'], support) : '<div class="panel-empty">No travel support cases.</div>'}</div>`;
}
function renderPool(data) {
  const rules = data.rules.map((r) => `<tr><td>${escapeHtml(r.regionCode)}</td><td>${escapeHtml(r.poolKind)}</td><td>${escapeHtml(r.vehicleClass)}</td><td>${escapeHtml(r.operatingMode)}</td><td>${escapeHtml(r.status)}</td><td><button class="text-button" data-pool-rule="${escapeHtml(r.regionCode)}|${escapeHtml(r.poolKind)}|${escapeHtml(r.vehicleClass)}" data-next-status="PENDING_LEGAL_REVIEW">Hold / review</button><button class="text-button" data-pool-rule="${escapeHtml(r.regionCode)}|${escapeHtml(r.poolKind)}|${escapeHtml(r.vehicleClass)}" data-next-status="SUSPENDED">Suspend</button><button class="text-button" data-pool-rule="${escapeHtml(r.regionCode)}|${escapeHtml(r.poolKind)}|${escapeHtml(r.vehicleClass)}" data-next-status="ACTIVE">Activate</button></td></tr>`).join('');
  const vehicles = data.vehicles.map((v) => `<tr><td>${escapeHtml(v.ownerName)}</td><td>${escapeHtml(v.vehicleClass)}</td><td>${escapeHtml(v.usageType)}</td><td>•••• ${escapeHtml(v.registrationLast4)}</td><td>${escapeHtml(v.verificationStatus)}</td><td><button class="text-button" data-pool-docs="${escapeHtml(v.id)}">Review documents</button></td></tr>`).join('');
  const docs = data.documents.map((d) => `<tr><td>${escapeHtml(d.vehicleId)}</td><td>${escapeHtml(d.documentType)}</td><td>${escapeHtml(d.status)}</td><td>Private vault</td><td>${escapeHtml(d.reviewNote)}</td><td><button class="text-button" data-pool-document="${escapeHtml(d.vehicleId)}|${escapeHtml(d.id)}" data-next-status="VERIFIED">Verify</button><button class="text-button" data-pool-document="${escapeHtml(d.vehicleId)}|${escapeHtml(d.id)}" data-next-status="REJECTED">Reject</button></td></tr>`).join('');
  return `<div class="admin-panel-card"><h3>Pooling market authorization gates</h3><p class="muted-note">Do not activate passenger or goods pooling until Indian counsel confirms the operating model and the State transport authority, aggregator-licence position, insurance and required vehicle permissions are documented. Interoperability is not a blanket exemption where USEME directly onboards drivers or vehicles. Keep Andhra Pradesh rules pending until written authority is on file.</p>${rules.length ? renderTable(['Region','Kind','Vehicle','Operating model','Status','Action'], rules) : '<div class="panel-empty">No pooling market rules configured.</div>'}</div><div class="admin-panel-card"><h3>Vehicle verification queue</h3><p class="muted-note">Only masked registration suffixes are displayed. Raw documents must remain in a private, malware-scanned document vault.</p>${vehicles.length ? renderTable(['Owner','Class','Use','Registration','Status','Action'], vehicles) : '<div class="panel-empty">No vehicle applications.</div>'}</div><div class="admin-panel-card"><h3>Document review queue</h3>${docs.length ? renderTable(['Vehicle','Document','Status','Evidence','Decision note','Action'], docs) : '<div class="panel-empty">No submitted vehicle documents loaded. The secure document-vault upload integration is still required.</div>'}</div>`;
}
function renderRevenue(data) {
  return `<div class="admin-panel-card"><h3>Configurable marketplace monetization</h3><p class="muted-note">Configuration only. Payment collection, settlement, refunds and tax invoices must be implemented and tested before charging. Fee activation requires a written commercial/legal review note. Travel fees additionally require partner authority.</p>${data.rules.map((r) => `<form class="revenue-rule-form" data-revenue-division="${r.division}"><h4>${escapeHtml(r.division.replaceAll('_',' '))}</h4><label class="form-label">Provider commission (%)<input class="form-input" name="commissionPct" type="number" min="0" max="${r.division === 'POOL_PASSENGER' ? '20' : '30'}" step="0.01" value="${(Number(r.providerCommissionBps)/100).toFixed(2)}"></label><label class="form-label">Customer fee (₹)<input class="form-input" name="customerFeeRupees" type="number" min="0" max="1000000" step="0.01" value="${(Number(r.customerFeePaise)/100).toFixed(2)}"></label><label class="form-label">Enabled <input type="checkbox" name="enabled" ${r.enabled?'checked':''}></label><label class="form-label">Disclosure<textarea class="form-input" name="disclosure" required minlength="20" maxlength="1000">${escapeHtml(r.disclosure)}</textarea></label><button class="button button-outline" type="submit">Save ${escapeHtml(r.division.toLowerCase())} rule</button><small>Collection: ${escapeHtml(r.collectionMode)} · Currently ${r.enabled?'enabled in configuration':'disabled'}</small></form>`).join('')}</div>`;
}
function renderAnalytics(data) {
  const cards = [
    ['Requests created · 30 days', data.marketplace.bookingsCreated],
    ['Completed jobs · 30 days', data.marketplace.bookingsCompleted],
    ['Cancelled jobs · 30 days', data.marketplace.bookingsCancelled],
    ['Completion / created', `${data.marketplace.completionVsCreatedPct}%`],
    ['Open grievances', data.operations.openSupportCases],
    ['Open safety reports', data.operations.openSafetyIncidents],
    ['Open warranty claims', data.operations.openWarrantyClaims],
    ['Pending verifications', data.operations.pendingVerifications],
    ['Pending partner applications', data.operations.pendingPartnerApplications],
  ];
  return `<div class="admin-stats">${cards.map(([label,value])=>`<div class="admin-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value ?? 0)}</strong></div>`).join('')}</div><div class="admin-panel-card"><h3>Operational response and data quality</h3><p>First provider response: <strong>${data.marketplace.firstProviderResponseMinutes === null ? 'Not available yet' : `${data.marketplace.firstProviderResponseMinutes} minutes average`}</strong>.</p><p>Travel requests in period: <strong>${data.operations.travelRequests}</strong> · Pool trips created: <strong>${data.operations.poolTrips}</strong>.</p><p class="muted-note">Generated ${escapeHtml(new Date(data.generatedAt).toLocaleString('en-IN'))}. Accounting totals are intentionally unavailable until payment-provider capture and settlement webhooks are connected and reconciled. These are operational counts, not audited financial statements.</p></div>`;
}
function renderPartners(data) {
  const rows=data.partners.map(p=>`<tr><td>${escapeHtml(p.displayName)}</td><td>${escapeHtml(p.partnerType)}</td><td>${escapeHtml(p.applicantName)}</td><td>${escapeHtml(p.regionCode)}</td><td>${escapeHtml(p.divisions.join(', '))}</td><td>${escapeHtml(p.status)}${p.authorizationConfirmed?' · authorized':''}</td><td>${escapeHtml(p.reviewNote||'—')}</td><td>${p.status==='PENDING_REVIEW'?`<button class="text-button" data-platform-partner="${p.id}" data-next-status="VERIFIED">Verify</button>`:''}${p.status==='VERIFIED'?`<button class="text-button" data-platform-partner="${p.id}" data-next-status="ACTIVE">Activate</button>`:''}<button class="text-button" data-platform-partner="${p.id}" data-next-status="SUSPENDED">Suspend</button><button class="text-button" data-platform-partner="${p.id}" data-next-status="REJECTED">Reject</button></td></tr>`).join('');
  return `<div class="admin-panel-card"><h3>Cross-marketplace partner network</h3><p class="muted-note">Partner identity verification is separate from commercial authorization. Activation requires a verified partner, a documented contract and confirmation that the specific regulated service/channel is authorized. Do not activate insurers, travel agents, telecom providers or transport operators without required licences and agreements.</p>${rows?renderTable(['Partner','Type','Applicant','Region','Divisions','Status','Review note','Action'],rows):'<div class="panel-empty">No partner applications.</div>'}</div>`;
}
function renderTrust(data) {
  const rows=data.verifications.map(v=>`<tr><td>${escapeHtml(v.applicantName||v.subjectId)}</td><td>${escapeHtml(v.subjectType)}</td><td>${escapeHtml(v.verificationType)}</td><td>${escapeHtml(v.status)}</td><td>${v.evidenceReference?'Private vault reference attached':'No vault evidence'}</td><td>${escapeHtml(v.reviewNote||'—')}</td><td><button class="text-button" data-verification="${v.id}" data-next-status="NEEDS_MORE_INFO">Request more</button>${v.evidenceReference?`<button class="text-button" data-verification="${v.id}" data-next-status="VERIFIED">Verify</button>`:''}<button class="text-button" data-verification="${v.id}" data-next-status="REJECTED">Reject</button></td></tr>`).join('');
  return `<div class="admin-panel-card"><h3>Identity, skill, licence and business verification</h3><p class="muted-note">Only opaque private-vault references are shown. Never download identity documents into this dashboard. Verification requires an authorized source, evidence review, expiry tracking and a written decision note.</p>${rows?renderTable(['Applicant','Subject','Check','Status','Evidence','Decision note','Action'],rows):'<div class="panel-empty">No verification requests.</div>'}</div>`;
}
function renderSupport(data) {
  const rows=data.supportCases.map(c=>`<tr><td>${escapeHtml(c.subject)}</td><td>${escapeHtml(c.requesterName)}</td><td>${escapeHtml(c.divisionCode)} · ${escapeHtml(c.caseType)}</td><td>${escapeHtml(c.priority)}</td><td>${escapeHtml(c.status)}</td><td>${escapeHtml(c.description)}</td><td><button class="text-button" data-support-reply="${c.id}">Reply</button><button class="text-button" data-support-status="${c.id}" data-next-status="IN_REVIEW">Review</button><button class="text-button" data-support-status="${c.id}" data-next-status="RESOLVED">Resolve</button></td></tr>`).join('');
  return `<div class="admin-panel-card"><h3>Human grievance and support queue</h3><p class="muted-note">Support descriptions and messages are encrypted at rest. Internal notes are hidden from requesters. Resolution needs a meaningful recorded summary; automated decisions are not used.</p>${rows?renderTable(['Subject','Requester','Division','Priority','Status','Description','Action'],rows):'<div class="panel-empty">No platform grievances.</div>'}</div>`;
}
function renderSafety(data) {
  const rows=data.incidents.map(i=>`<tr><td>${escapeHtml(i.reporterName)}</td><td>${escapeHtml(i.divisionCode)}</td><td>${escapeHtml(i.incidentType)}</td><td>${escapeHtml(i.severity)}</td><td>${i.immediateAssistanceRequested?'Assistance requested':'—'}</td><td>${escapeHtml(i.status)}</td><td><button class="text-button" data-safety-open="${i.id}">Open restricted details</button><button class="text-button" data-safety-status="${i.id}" data-next-status="ACKNOWLEDGED">Acknowledge</button><button class="text-button" data-safety-status="${i.id}" data-next-status="FOLLOW_UP">Follow up</button></td></tr>`).join('');
  return `<div class="admin-panel-card"><h3>Cross-division safety incident queue</h3><p class="muted-note">This dashboard records and escalates incidents but does not contact emergency services. The operations team must follow the actual emergency-response runbook. Private details are retrieved only when an authorized administrator opens an incident.</p>${rows?renderTable(['Reporter','Division','Incident','Severity','Assistance','Status','Action'],rows):'<div class="panel-empty">No safety incidents.</div>'}<pre id="safety-detail" class="panel-empty" aria-live="polite">Select an incident to view its restricted report.</pre></div>`;
}
function renderWarranties(data) {
  const rows=data.claims.map(c=>`<tr><td>${escapeHtml(c.bookingId)}</td><td>${escapeHtml(c.requesterName)}</td><td>${escapeHtml(c.description)}</td><td>${escapeHtml(c.providerResponse||'No provider response')}</td><td>${escapeHtml(c.status)}</td><td><button class="text-button" data-warranty-status="${c.id}" data-next-status="IN_REVIEW">Review</button><button class="text-button" data-warranty-status="${c.id}" data-next-status="ACCEPTED">Accept</button><button class="text-button" data-warranty-status="${c.id}" data-next-status="REJECTED">Reject</button><button class="text-button" data-warranty-status="${c.id}" data-next-status="RESOLVED">Resolve</button></td></tr>`).join('');
  return `<div class="admin-panel-card"><h3>Workmanship warranty aftercare</h3><p class="muted-note">Warranty terms are provided by the service provider and are not an insurance policy. Final decisions require recorded reasons and must follow the displayed warranty terms and applicable consumer rights.</p>${rows?renderTable(['Booking','Customer','Claim','Provider response','Status','Action'],rows):'<div class="panel-empty">No warranty claims.</div>'}</div>`;
}
function renderPrivacy(data) {
  const rows=data.privacyRequests.map(p=>`<tr><td>${escapeHtml(p.userName)}</td><td>${escapeHtml(p.requestType)}</td><td>${escapeHtml(p.status)}</td><td>${new Date(p.createdAt).toLocaleString('en-IN')}</td><td>${escapeHtml(p.resolutionNote||'—')}</td><td><button class="text-button" data-privacy-status="${p.id}" data-next-status="IN_REVIEW">Review</button><button class="text-button" data-privacy-status="${p.id}" data-next-status="ON_HOLD_LEGAL_RETENTION">Retention hold</button><button class="text-button" data-privacy-status="${p.id}" data-next-status="APPROVED_FOR_ERASURE">Approve erasure workflow</button></td></tr>`).join('');
  return `<div class="admin-panel-card"><h3>Privacy and data-rights requests</h3><p class="muted-note">A deletion request must be assessed against legal and financial retention, active disputes, fraud controls and partner records. Approval does not delete data; a separately secured erasure workflow is still required. Raw identity documents are not exposed here.</p>${rows?renderTable(['User','Request','Status','Received','Decision note','Action'],rows):'<div class="panel-empty">No privacy requests.</div>'}</div>`;
}
function renderLedger(data) {
  const rows=data.journals.map(j=>`<tr><td>${escapeHtml(j.sourceType)}</td><td>${escapeHtml(j.externalReference)}</td><td>${escapeHtml(j.currency)}</td><td>${escapeHtml(j.description)}</td><td>${j.entries.length} entries</td><td>${new Date(j.createdAt).toLocaleString('en-IN')}</td><td>${j.entries.map(e=>`${escapeHtml(e.direction)} ${escapeHtml(e.accountCode)} ${Number(e.amountPaise).toLocaleString('en-IN')} paise`).join('<br>')}</td></tr>`).join('');
  return `<div class="admin-panel-card"><h3>Immutable double-entry accounting records</h3><p class="muted-note">Accounting records only. This ledger does not collect or hold customer funds, confirm gateway settlement, pay workers or provide escrow. In production, journals must be posted by signed, idempotent payment-provider events and reconciled to bank/settlement reports.</p>${rows?renderTable(['Source','External reference','Currency','Description','Entries','Recorded','Journal lines'],rows):'<div class="panel-empty">No external financial events have been recorded.</div>'}</div>`;
}
function renderContentRights(data) {
  const rows = data.reports.map((r) => `<tr><td>${escapeHtml(r.referenceCode)}</td><td>${escapeHtml(r.reportType)}</td><td>${escapeHtml(r.claimantName)}<br><small>${escapeHtml(r.claimantEmail)}</small></td><td>${escapeHtml(r.reportedContentUrl)}</td><td>${escapeHtml(r.status)}</td><td>${escapeHtml(r.actionTaken)}</td><td><button class="text-button" data-ip-review="${r.id}" data-next-status="UNDER_REVIEW">Review</button><button class="text-button" data-ip-review="${r.id}" data-next-status="INFO_REQUESTED">Request info</button><button class="text-button" data-ip-review="${r.id}" data-next-status="ACTION_TAKEN">Action taken</button><button class="text-button" data-ip-review="${r.id}" data-next-status="NO_ACTION">No action</button></td></tr>`).join('');
  return `<div class="admin-panel-card"><h3>Copyright and intellectual-property reports</h3><p class="muted-note">Claimant contact details and evidence are encrypted at rest and exposed only to administrators. A report does not itself establish infringement and does not automatically remove content. Record the evidence reviewed, applicable legal basis and reasoned action. Obtain legal review for urgent or contested cases.</p>${rows?renderTable(['Reference','Type','Claimant','Reported content','Status','Action','Review'],rows):'<div class="panel-empty">No intellectual-property reports.</div>'}</div>`;
}
function renderCategories(data) {
  const rows = data.categories.map((c) => `<tr><td>${escapeHtml(c.parentName ? `${c.parentName} › ${c.name}` : c.name)}</td><td>${escapeHtml(c.slug)}</td><td>${c.active ? 'Active' : 'Disabled'}</td><td>${escapeHtml(c.launchStatus)}</td><td>${escapeHtml(c.eligibilityNote || '—')}</td><td>${c.parentId ? `<button class="text-button" data-category-launch="${c.id}" data-current-status="${escapeHtml(c.launchStatus)}">Change gate</button>` : 'Division' }<button class="text-button" data-category-toggle="${c.id}" data-active="${c.active ? 'false' : 'true'}">${c.active ? 'Disable' : 'Enable'}</button></td></tr>`).join('');
  const interests = (data.interests || []).map((i) => `<tr><td>${escapeHtml(i.customerName)}<small>${escapeHtml(i.customerEmail)}</small></td><td>${escapeHtml(i.parentName ? `${i.parentName} › ${i.categoryName}` : i.categoryName)}</td><td>${escapeHtml(i.status)}</td><td>${escapeHtml(i.note || '—')}</td><td><button class="text-button" data-interest="${i.id}" data-next-status="CONTACTED">Mark contacted</button><button class="text-button" data-interest="${i.id}" data-next-status="RESOLVED">Resolve</button></td></tr>`).join('');
  return `<div class="admin-panel-card"><h3>Create a service category</h3><form class="admin-inline-form" id="category-form"><input name="name" placeholder="Category name" required maxlength="80"><input name="slug" placeholder="slug (optional)" maxlength="80"><input name="icon" placeholder="Icon" maxlength="8"><button type="submit">Add category</button></form></div><div class="admin-panel-card"><h3>Service catalogue & launch gates</h3><p class="muted-note">A listed service is not automatically open for booking. Change a service to AVAILABLE only after documenting provider verification, licences, partner authority and local approval applicable to that service. The API enforces the gate server-side.</p>${renderTable(['Service','Slug','Active','Launch gate','Eligibility / review note','Action'], rows)}</div><div class="admin-panel-card"><h3>Customer service-interest queue</h3>${interests.length ? renderTable(['Customer','Requested service','Status','Note','Action'], interests) : '<div class="panel-empty">No customers have registered interest in gated services.</div>'}</div>`;
}
async function loadTab(tab = currentTab) {
  currentTab = tab; clearAlert();
  document.querySelectorAll('.admin-tab').forEach((item) => item.classList.toggle('active', item.dataset.tab === tab));
  const headings = { overview: ['Platform overview', "A clear view of what's happening across USEME."], bookings: ['Booking operations', 'Service requests and the coordination lifecycle.'], users: ['People and capabilities', 'Universal accounts with additive roles.'], reviews: ['Review moderation', 'Transparent customer and worker feedback.'], categories: ['Service catalog', 'Configure discoverable service categories.'], protection: ['Worker protection', 'Work incidents and human support cases.'], travel: ['Travel Connect', 'Agency verification, partner approvals and refund support.'], pool: ['Vehicle pooling', 'Passenger sharing and shared goods capacity with State-by-State launch gates.'], revenue: ['Revenue rules', 'Disclosed fees and commission configuration.'], analytics: ['Operational analytics', 'Real marketplace performance and service-quality indicators.'], partners: ['Partner network', 'Review business identity separately from service authorization.'], trust: ['Verification queue', 'Identity, practical skill, licence and business checks.'], support: ['Human grievance desk', 'Transparent customer and worker complaint resolution.'], safety: ['Safety operations', 'Restricted incident review and human follow-up.'], warranties: ['Warranty and aftercare', 'Provider-issued workmanship cover and customer claims.'], privacy: ['Privacy requests', 'Consent history, data exports and accountable deletion review.'], ledger: ['Financial ledger', 'Immutable double-entry records, not a payment processor.'], 'ip-rights': ['Copyright and IP reports', 'Human review of rights-holder notices and counter-responses.'] };
  $('#admin-heading').textContent = headings[tab][0]; $('#admin-subheading').textContent = headings[tab][1];
  $('#admin-panel').innerHTML = '<div class="admin-loading">Loading verified platform records…</div>';
  try {
    if (tab === 'overview') dataCache.overview = await api('/api/admin/overview');
    if (tab === 'bookings') dataCache.bookings = await api('/api/admin/bookings');
    if (tab === 'users') dataCache.users = await api('/api/admin/users');
    if (tab === 'reviews') dataCache.reviews = await api('/api/admin/reviews');
    if (tab === 'categories') { const [categories, interests] = await Promise.all([api('/api/admin/categories'), api('/api/admin/category-interests')]); dataCache.categories = { categories: categories.categories, interests: interests.interests }; }
    if (tab === 'protection') { const [incidents, supportCases] = await Promise.all([api('/api/admin/worker-incidents'), api('/api/admin/worker-support-cases')]); dataCache.protection = { incidents: incidents.incidents, supportCases: supportCases.supportCases }; }
    if (tab === 'travel') { const [partners, agencies, supportCases] = await Promise.all([api('/api/admin/travel/partners'), api('/api/admin/travel/agencies'), api('/api/admin/travel/support-cases')]); dataCache.travel = { partners: partners.partners, agencies: agencies.agencies, supportCases: supportCases.supportCases }; }
    if (tab === 'pool') { const [rules, vehicles] = await Promise.all([api('/api/admin/pool/rules'), api('/api/admin/pool/vehicles')]); const docs = []; for (const v of vehicles.vehicles) { const d = await api(`/api/admin/pool/vehicles/${v.id}/documents`); docs.push(...d.documents.map(x => ({...x,vehicleId:v.id}))); } dataCache.pool = { rules: rules.rules, vehicles: vehicles.vehicles, documents: docs }; }
    if (tab === 'revenue') { const rules = await api('/api/admin/revenue-rules'); dataCache.revenue = { rules: rules.revenueRules }; }
    if (tab === 'analytics') dataCache.analytics = await api('/api/admin/analytics');
    if (tab === 'partners') dataCache.partners = await api('/api/admin/partners');
    if (tab === 'trust') dataCache.trust = await api('/api/admin/verifications');
    if (tab === 'support') dataCache.support = await api('/api/admin/support/cases');
    if (tab === 'safety') dataCache.safety = await api('/api/admin/safety/incidents');
    if (tab === 'warranties') dataCache.warranties = await api('/api/admin/warranty-claims');
    if (tab === 'privacy') dataCache.privacy = await api('/api/admin/privacy/requests');
    if (tab === 'ledger') dataCache.ledger = await api('/api/admin/ledger/journals');
    if (tab === 'ip-rights') dataCache.ipRights = await api('/api/admin/content-rights/reports');
    $('#admin-panel').innerHTML = ({ overview: renderOverview(dataCache.overview), bookings: renderBookings(dataCache.bookings), users: renderUsers(dataCache.users), reviews: renderReviews(dataCache.reviews), categories: renderCategories(dataCache.categories), protection: renderProtection(dataCache.protection), travel: renderTravel(dataCache.travel), pool: renderPool(dataCache.pool), revenue: renderRevenue(dataCache.revenue), analytics: renderAnalytics(dataCache.analytics), partners: renderPartners(dataCache.partners), trust: renderTrust(dataCache.trust), support: renderSupport(dataCache.support), safety: renderSafety(dataCache.safety), warranties: renderWarranties(dataCache.warranties), privacy: renderPrivacy(dataCache.privacy), ledger: renderLedger(dataCache.ledger), 'ip-rights': renderContentRights(dataCache.ipRights) })[tab];
  } catch (error) { showAlert(error.message); $('#admin-panel').innerHTML = '<div class="panel-empty">This section could not be loaded. Check the current account permissions.</div>'; }
}
async function boot() {
  try {
    const result = await api('/api/me'); user = result.user;
    if (!user.roles.includes('admin')) throw new Error('This account does not have administrator permissions. Sign out and use an administrator account.');
    $('#admin-user').textContent = user.displayName;
    await loadTab('overview');
  } catch (error) { $('#admin-user').textContent = ''; renderLogin(); if (error.message !== 'Authentication is required.') showAlert(error.message); }
}
document.addEventListener('click', async (event) => {
  const tab = event.target.closest('[data-tab]');
  if (tab) await loadTab(tab.dataset.tab);
  const categoryLaunch = event.target.closest('[data-category-launch]');
  if (categoryLaunch) {
    const launchStatus = (prompt('Enter one status: AVAILABLE, VERIFICATION_REQUIRED, LICENSE_REQUIRED, PARTNER_REQUIRED, REGION_REVIEW_REQUIRED or DISABLED', categoryLaunch.dataset.currentStatus) || '').trim().toUpperCase();
    const allowed = ['AVAILABLE','VERIFICATION_REQUIRED','LICENSE_REQUIRED','PARTNER_REQUIRED','REGION_REVIEW_REQUIRED','DISABLED'];
    if (!allowed.includes(launchStatus)) { toast('No valid launch-gate change selected.'); return; }
    const reviewNote = prompt('Record the evidence, partner/licence approval or reason for this gate change (at least 20 characters):') || '';
    if (reviewNote.trim().length < 20) { toast('A review note of at least 20 characters is required.'); return; }
    if (launchStatus === 'AVAILABLE' && !confirm('Confirm that all applicable provider, licence, partner, regional, safety and operational checks are genuinely complete?')) return;
    try { await api(`/api/admin/categories/${categoryLaunch.dataset.categoryLaunch}/launch-status`, { method:'PATCH', body:JSON.stringify({launchStatus,reviewNote}) }); toast(`Service launch gate changed to ${launchStatus}.`); await loadTab('categories'); }
    catch(error) { toast(error.message); }
  }
  const categoryInterest = event.target.closest('[data-interest]');
  if (categoryInterest) {
    const note = prompt('Add a follow-up note (at least 8 characters):') || '';
    if (note.trim().length < 8) { toast('A follow-up note is required.'); return; }
    try { await api(`/api/admin/category-interests/${categoryInterest.dataset.interest}`, { method:'PATCH', body:JSON.stringify({status:categoryInterest.dataset.nextStatus,note}) }); toast('Customer interest updated.'); await loadTab('categories'); }
    catch(error) { toast(error.message); }
  }
  const review = event.target.closest('[data-review-toggle]');
  if (review) {
    try { await api(`/api/admin/reviews/${review.dataset.reviewToggle}`, { method: 'PATCH', body: JSON.stringify({ status: review.dataset.status }) }); toast('Review moderation updated.'); await loadTab('reviews'); }
    catch (error) { toast(error.message); }
  }
  const toggle = event.target.closest('[data-category-toggle]');
  if (toggle) {
    try { await api(`/api/admin/categories/${toggle.dataset.categoryToggle}`, { method: 'PATCH', body: JSON.stringify({ active: toggle.dataset.active === 'true' }) }); toast('Category setting updated.'); await loadTab('categories'); }
    catch (error) { toast(error.message); }
  }
  const incident = event.target.closest('[data-incident-status]');
  if (incident) { try { await api(`/api/admin/worker-incidents/${incident.dataset.incidentStatus}`, { method: 'PATCH', body: JSON.stringify({ status: incident.dataset.nextStatus }) }); toast('Incident status updated.'); await loadTab('protection'); } catch (error) { toast(error.message); } }
  const workerCase = event.target.closest('[data-worker-case]');
  if (workerCase) { const note = prompt('Add a case note (required when resolving/closing):', ''); try { await api(`/api/admin/worker-support-cases/${workerCase.dataset.workerCase}`, { method: 'PATCH', body: JSON.stringify({ status: workerCase.dataset.nextStatus, resolutionNote: note || '' }) }); toast('Worker support case updated.'); await loadTab('protection'); } catch (error) { toast(error.message); } }
  const partner = event.target.closest('[data-partner-action]');
  if (partner) { const note = prompt('Enter contract, permission and credential review evidence (at least 12 characters):'); if (!note) return; const authorizationConfirmed = partner.dataset.nextStatus !== 'ACTIVE' || confirm('Confirm that USEME has written authorization for this exact partner/integration route and compliance has reviewed it?'); try { await api(`/api/admin/travel/partners/${partner.dataset.partnerAction}`, { method: 'PATCH', body: JSON.stringify({ status: partner.dataset.nextStatus, statusNote: note, authorizationConfirmed }) }); toast('Travel partner status updated.'); await loadTab('travel'); } catch (error) { toast(error.message); } }
  const agency = event.target.closest('[data-agency-action]');
  if (agency) { const note = prompt('Record the agency verification decision and evidence checked (at least 12 characters):'); if (!note) return; try { await api(`/api/admin/travel/agencies/${agency.dataset.agencyAction}`, { method: 'PATCH', body: JSON.stringify({ status: agency.dataset.nextStatus, verificationNote: note }) }); toast('Travel agency status updated.'); await loadTab('travel'); } catch (error) { toast(error.message); } }
  const poolRule = event.target.closest('[data-pool-rule]');
  if (poolRule) {
    const [regionCode, poolKind, vehicleClass] = poolRule.dataset.poolRule.split('|');
    const nextStatus = poolRule.dataset.nextStatus; let body = { status: nextStatus, operatingMode: 'DIRECT_AGGREGATOR' };
    if (nextStatus === 'ACTIVE') {
      body.legalReviewReference = prompt('Legal opinion / review reference:') || '';
      body.transportAuthorityReference = prompt('Written State transport authority approval reference:') || '';
      body.aggregatorLicenceReference = prompt('State aggregator licence / formal authorization reference:') || '';
      body.insuranceReviewReference = prompt('Insurance product / compliance approval reference:') || '';
      body.reviewNote = prompt('Detailed reasoned review note (at least 40 characters):') || '';
      if (!body.legalReviewReference || !body.transportAuthorityReference || !body.aggregatorLicenceReference || !body.insuranceReviewReference || body.reviewNote.length < 40 || !confirm('Activate only if every approval is genuine, current and verified. Continue?')) return;
    } else { body.reviewNote = prompt('Record why this market rule is being held or suspended (at least 12 characters):') || ''; if (body.reviewNote.length < 12) return; }
    try { await api(`/api/admin/pool/rules/${regionCode}/${poolKind}/${vehicleClass}`, { method: 'PATCH', body: JSON.stringify(body) }); toast(`Pooling rule set to ${nextStatus}.`); await loadTab('pool'); }
    catch (error) { toast(error.message); }
  }
  const poolDocs = event.target.closest('[data-pool-docs]');
  if (poolDocs) { try { const d = await api(`/api/admin/pool/vehicles/${poolDocs.dataset.poolDocs}/documents`); toast(d.documents.length ? `${d.documents.length} document record(s) loaded in the review table.` : 'No documents submitted for this vehicle yet.'); dataCache.pool.documents = d.documents.map(x=>({...x,vehicleId:poolDocs.dataset.poolDocs})); await loadTab('pool'); } catch(error) { toast(error.message); } }
  const poolDocument = event.target.closest('[data-pool-document]');
  if (poolDocument) { const [vehicleId, documentId] = poolDocument.dataset.poolDocument.split('|'); const reviewNote = prompt('Document review note:'); if (!reviewNote || reviewNote.trim().length < 8) return; try { await api(`/api/admin/pool/vehicles/${vehicleId}/documents/${documentId}`, { method: 'PATCH', body: JSON.stringify({ status: poolDocument.dataset.nextStatus, reviewNote }) }); toast(`Vehicle document marked ${poolDocument.dataset.nextStatus}.`); await loadTab('pool'); } catch(error) { toast(error.message); } }
  const travelCase = event.target.closest('[data-travel-case]');
  if (travelCase) { const note = prompt('Add a support case note:'); try { await api(`/api/admin/travel/support-cases/${travelCase.dataset.travelCase}`, { method: 'PATCH', body: JSON.stringify({ status: travelCase.dataset.nextStatus, resolutionNote: note || '' }) }); toast('Travel support case updated.'); await loadTab('travel'); } catch (error) { toast(error.message); } }
  const platformPartner = event.target.closest('[data-platform-partner]');
  if (platformPartner) { const status=platformPartner.dataset.nextStatus; const reviewNote=prompt('Record the partner due-diligence, identity and authorization checks (at least 20 characters):'); if(!reviewNote||reviewNote.trim().length<20)return; const authorizationConfirmed=status==='ACTIVE'&&confirm('Confirm written authority and compliance approval for the exact division, licence and integration channel?'); try{await api(`/api/admin/partners/${platformPartner.dataset.platformPartner}`,{method:'PATCH',body:JSON.stringify({status,reviewNote,authorizationConfirmed})});toast('Platform partner review saved.');await loadTab('partners');}catch(error){toast(error.message);} }
  const verification = event.target.closest('[data-verification]');
  if (verification) { const status=verification.dataset.nextStatus; const reviewNote=prompt('Record the evidence checked and reasoned decision (at least 12 characters):'); if(!reviewNote||reviewNote.trim().length<12)return; const evidenceChecked=status==='VERIFIED'&&confirm('Confirm the evidence was checked against an authorized source and private vault record?'); try{await api(`/api/admin/verifications/${verification.dataset.verification}`,{method:'PATCH',body:JSON.stringify({status,reviewNote,evidenceChecked})});toast('Verification decision saved.');await loadTab('trust');}catch(error){toast(error.message);} }
  const supportStatus = event.target.closest('[data-support-status]');
  if (supportStatus) { const status=supportStatus.dataset.nextStatus; const resolutionSummary=prompt('Enter the support decision / resolution note (required for resolution):')||''; if(['RESOLVED','CLOSED'].includes(status)&&resolutionSummary.trim().length<12)return; try{await api(`/api/admin/support/cases/${supportStatus.dataset.supportStatus}`,{method:'PATCH',body:JSON.stringify({status,resolutionSummary})});toast('Support case updated.');await loadTab('support');}catch(error){toast(error.message);} }
  const supportReply = event.target.closest('[data-support-reply]');
  if (supportReply) { const body=prompt('Reply to the requester:'); if(!body)return; try{await api(`/api/admin/support/cases/${supportReply.dataset.supportReply}/messages`,{method:'POST',body:JSON.stringify({body,internal:false})});toast('Reply added to support case.');await loadTab('support');}catch(error){toast(error.message);} }
  const safetyOpen = event.target.closest('[data-safety-open]');
  if (safetyOpen) { try{const response=await api(`/api/admin/safety/incidents/${safetyOpen.dataset.safetyOpen}`); const target=$('#safety-detail'); target.textContent=JSON.stringify(response.incident,null,2); }catch(error){toast(error.message);} }
  const safetyStatus = event.target.closest('[data-safety-status]');
  if (safetyStatus) { const note=prompt('Record the safety follow-up / handoff note:'); if(!note)return; try{await api(`/api/admin/safety/incidents/${safetyStatus.dataset.safetyStatus}`,{method:'PATCH',body:JSON.stringify({status:safetyStatus.dataset.nextStatus,note})});toast('Safety follow-up recorded.');await loadTab('safety');}catch(error){toast(error.message);} }
  const warrantyStatus = event.target.closest('[data-warranty-status]');
  if (warrantyStatus) { const status=warrantyStatus.dataset.nextStatus; const resolutionNote=prompt('Record the warranty decision and reason:')||''; if(['ACCEPTED','REJECTED','RESOLVED'].includes(status)&&resolutionNote.trim().length<12)return; try{await api(`/api/admin/warranty-claims/${warrantyStatus.dataset.warrantyStatus}`,{method:'PATCH',body:JSON.stringify({status,resolutionNote})});toast('Warranty claim updated.');await loadTab('warranties');}catch(error){toast(error.message);} }
  const privacyStatus = event.target.closest('[data-privacy-status]');
  if (privacyStatus) { const status=privacyStatus.dataset.nextStatus; const resolutionNote=prompt('Record the retention/legal review and next action:'); if(!resolutionNote)return; try{await api(`/api/admin/privacy/requests/${privacyStatus.dataset.privacyStatus}`,{method:'PATCH',body:JSON.stringify({status,resolutionNote})});toast('Privacy request review saved. No records were automatically erased.');await loadTab('privacy');}catch(error){toast(error.message);} }
  const ipReview = event.target.closest('[data-ip-review]');
  if (ipReview) {
    const status = ipReview.dataset.nextStatus;
    const actionChoices = status === 'ACTION_TAKEN' ? 'TEMPORARY_RESTRICTION, CONTENT_REMOVED, CONTENT_RESTORED, REQUEST_MORE_INFORMATION, REFERRED_FOR_LEGAL_REVIEW' : 'NONE, REQUEST_MORE_INFORMATION';
    const actionTaken = (prompt(`Select action: ${actionChoices}`, status === 'ACTION_TAKEN' ? 'REFERRED_FOR_LEGAL_REVIEW' : 'NONE') || '').trim().toUpperCase();
    if (!actionChoices.split(', ').includes(actionTaken)) { toast('Choose an action shown in the prompt.'); return; }
    const reviewNote = prompt('Record the evidence reviewed, reason and any legal escalation (at least 20 characters):') || '';
    if (reviewNote.trim().length < 20) { toast('A reasoned review note of at least 20 characters is required.'); return; }
    if (['CONTENT_REMOVED','TEMPORARY_RESTRICTION'].includes(actionTaken) && !confirm('Confirm that this restriction is justified by the evidence and applicable policy/legal direction?')) return;
    try { await api(`/api/admin/content-rights/reports/${ipReview.dataset.ipReview}`, { method: 'PATCH', body: JSON.stringify({ status, actionTaken, reviewNote }) }); toast('IP report decision recorded.'); await loadTab('ip-rights'); }
    catch (error) { toast(error.message); }
  }
});
document.addEventListener('submit', async (event) => {
  if (event.target.matches('#admin-login-form')) {
    event.preventDefault(); const body = Object.fromEntries(new FormData(event.target).entries());
    try { await api('/api/auth/login', { method: 'POST', body: JSON.stringify(body) }); await boot(); }
    catch (error) { $('#admin-login-error').textContent = error.message; $('#admin-login-error').classList.remove('hidden'); }
  }
  if (event.target.matches('#category-form')) {
    event.preventDefault(); const body = Object.fromEntries(new FormData(event.target).entries());
    try { await api('/api/admin/categories', { method: 'POST', body: JSON.stringify(body) }); toast('Service category created.'); await loadTab('categories'); }
    catch (error) { toast(error.message); }
  }
  if (event.target.matches('.revenue-rule-form')) {
    event.preventDefault(); const form = event.target; const data = Object.fromEntries(new FormData(form).entries());
    const authorizationNote = prompt('Document the commercial, legal and payment-settlement review approving this revenue rule:'); if (!authorizationNote) return;
    const body = { providerCommissionBps: Math.round(Number(data.commissionPct) * 100), customerFeePaise: Math.round(Number(data.customerFeeRupees) * 100), enabled: form.querySelector('[name=enabled]').checked, disclosure: data.disclosure, authorizationNote, partnerFeeAuthorizationConfirmed: form.dataset.revenueDivision !== 'TRAVEL' || confirm('Confirm written partner authorization for the travel commission/fee?'), poolingAuthorityConfirmed: !['POOL_PASSENGER','POOL_GOODS'].includes(form.dataset.revenueDivision) || confirm('Confirm State transport/legal approval, aggregator licence position, insurance, driver payout protection and compliant settlement for this exact pool type?') };
    try { await api(`/api/admin/revenue-rules/${form.dataset.revenueDivision}`, { method: 'PATCH', body: JSON.stringify(body) }); toast('Revenue rule configuration updated. No payment has been collected.'); await loadTab('revenue'); }
    catch (error) { toast(error.message); }
  }
});
$('#admin-signout').addEventListener('click', async () => { try { await api('/api/auth/logout', { method: 'POST', body: '{}' }); location.reload(); } catch (error) { toast(error.message); } });
boot();
