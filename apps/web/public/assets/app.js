const state = { user: null, preferences: null, categories: [], view: 'home', authMode: 'login', pendingCategory: null, pendingIntent: null, filter: '', pendingUploadBookingId: null, pendingUploadRemainingFiles: null, pendingUploadOptions: null, activeConversation: null, activeConversationStream: null };
const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const currencyPrecision = (currency) => new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits;
const formatMoney = (minorUnits, currency = 'INR') => {
  const code = /^[A-Z]{3}$/.test(String(currency)) ? currency : 'INR';
  let amount;
  if (typeof minorUnits === 'bigint') amount = minorUnits;
  else if (typeof minorUnits === 'number' && Number.isSafeInteger(minorUnits)) amount = BigInt(minorUnits);
  else if (typeof minorUnits === 'string' && /^(?:0|[1-9][0-9]*)$/.test(minorUnits)) {
    amount = BigInt(minorUnits);
  } else return '—';
  if (amount < 0n) return '—';
  const locale = state.preferences?.locale || 'en-IN';
  const precision = currencyPrecision(code);
  const scale = 10n ** BigInt(precision);
  const whole = amount / scale;
  const fraction = amount % scale;
  const template = new Intl.NumberFormat(locale, {
    style: 'currency', currency: code, minimumFractionDigits: precision, maximumFractionDigits: precision
  }).formatToParts(0);
  const integerText = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(whole);
  const fractionText = precision ? new Intl.NumberFormat(locale, {
    useGrouping: false, minimumIntegerDigits: precision, maximumFractionDigits: 0
  }).format(fraction) : '';
  const output = [];
  let integerInserted = false;
  for (const part of template) {
    if (part.type === 'integer') {
      if (!integerInserted) output.push(integerText);
      integerInserted = true;
    } else if (part.type === 'group') {
      // Integer grouping is already included in integerText.
    } else if (part.type === 'fraction') output.push(fractionText);
    else output.push(part.value);
  }
  return output.join('');
};
function parseMoneyInputToMinorUnits(raw, currency) {
  const value = String(raw ?? '').trim();
  if (!/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(value)) throw new Error('Enter a non-negative amount using a dot for decimals and no grouping separators.');
  const precision = currencyPrecision(currency);
  const [whole, fraction = ''] = value.split('.');
  if (fraction.length > precision) throw new Error(currency + ' supports at most ' + precision + ' decimal places.');
  const amount = BigInt(whole) * (10n ** BigInt(precision)) + (precision ? BigInt((fraction + '0'.repeat(precision)).slice(0, precision) || '0') : 0n);
  if (amount < 1n || amount > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Enter a positive amount within the supported limit.');
  return Number(amount);
}
const currentUiLanguage = () => state.preferences?.languageProfile?.display || navigator.language || 'en';
const uiText = (key, fallback) => globalThis.USEME_I18N?.translate(key, currentUiLanguage()) || fallback;
function applyUiLanguage() {
  globalThis.USEME_I18N?.apply(document, currentUiLanguage());
  updateHeader();
}
const initials = (name = '') => name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || 'U';

async function api(url, options = {}) {
  const headers = { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.method && options.method !== 'GET' ? { 'X-USEME-Client': 'web' } : {}), ...options.headers };
  const response = await fetch(url, { credentials: 'same-origin', ...options, headers });
  const data = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = Array.isArray(data.message) ? data.message.join(' ') : data.message;
    throw new Error(data.error || message || `Request failed (${response.status}).`);
  }
  return data;
}
async function reencodeEvidenceImage(file) {
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = objectUrl;
    await image.decode();
    const maxDimension = 2560;
    const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('Image processing is not available in this browser.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('Could not prepare this image safely.')), 'image/webp', 0.82));
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.webp', { type: 'image/webp', lastModified: Date.now() });
  } finally { URL.revokeObjectURL(objectUrl); }
}
async function uploadEvidence(bookingId, file, shareWithProviders, evidenceNote) {
  const prepared = file.type.startsWith('image/') ? await reencodeEvidenceImage(file) : file;
  const params = new URLSearchParams({ filename: prepared.name, caption: evidenceNote || '', shareWithProviders: String(shareWithProviders) });
  const response = await fetch(`/api/bookings/${bookingId}/attachments?${params}`, {
    method: 'POST', credentials: 'same-origin',
    headers: { 'X-USEME-Client': 'web', 'Content-Type': 'application/octet-stream' },
    body: prepared,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Attachment upload failed (${response.status}).`);
  return result.attachment;
}
function renderEvidenceSelection() {
  const files = [...($('#booking-files')?.files || [])];
  const node = $('#booking-file-list');
  if (!node) return;
  if (!files.length) { node.textContent = 'Up to 5 photos (8 MB each) and 1 video (20 MB, 45 seconds maximum). Images are resized and re-encoded before upload.'; return; }
  node.textContent = files.map((file) => `${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB)`).join(' · ');
}

function formatEstimate(offer) {
  const min = Number(offer.estimatedMinMinutes ?? offer.estimatedMinutes);
  const max = Number(offer.estimatedMaxMinutes ?? offer.estimatedMinutes);
  if (!Number.isFinite(min) || !Number.isFinite(max) || min < 1 || max < min) return '';
  const range = min === max ? `${min} min` : `${min}–${max} min`;
  return `Estimated on-site time: ${range}`;
}

function renderEvidenceGallery(items = []) {
  if (!items.length) return '';
  return `<div class="evidence-gallery">${items.map((item) => {
    const preview = escapeHtml(item.previewUrl || item.downloadUrl);
    const filename = escapeHtml(item.filename);
    const caption = item.caption ? `<small>${escapeHtml(item.caption)}</small>` : '';
    const scan = item.scanStatus && item.scanStatus !== 'SCANNED_CLEAN' ? `<small class="evidence-state">${escapeHtml(item.scanStatus.replaceAll('_', ' ').toLowerCase())}</small>` : '';
    if (item.mediaKind === 'IMAGE') return `<figure class="evidence-tile"><a href="${escapeHtml(item.downloadUrl)}" target="_blank" rel="noopener"><img loading="lazy" src="${preview}" alt="Service evidence: ${filename}"></a><figcaption>${filename}${caption}${scan}</figcaption></figure>`;
    return `<figure class="evidence-tile evidence-video"><video controls preload="metadata" playsinline controlsList="nodownload" src="${preview}"></video><figcaption>${filename}${item.durationSeconds ? ` · ${Number(item.durationSeconds)} sec` : ''}${caption}${scan}</figcaption></figure>`;
  }).join('')}</div>`;
}

function toast(message) { const node = $('#toast'); if (!node) return; node.textContent = message; node.classList.add('show'); clearTimeout(toast.timer); toast.timer = setTimeout(() => node.classList.remove('show'), 3200); }
function showError(target, message) { const node = $(target); node.textContent = message; node.classList.remove('hidden'); }
function clearError(target) { const node = $(target); node.textContent = ''; node.classList.add('hidden'); }
function openAuth(mode = 'login', role = 'customer') {
  state.authMode = mode;
  const dialog = $('#auth-dialog');
  $('#register-fields').classList.toggle('hidden', mode !== 'register');
  $('#register-consents').classList.toggle('hidden', mode !== 'register');
  $('#register-consents').disabled = mode !== 'register';
  $('#auth-title').textContent = mode === 'register' ? 'Let’s get started.' : 'Good to have you here.';
  $('#auth-subtitle').textContent = mode === 'register' ? 'One account. Room to do more.' : 'Sign in to continue your journey.';
  $('#auth-submit').innerHTML = mode === 'register' ? 'Create my account <span>↗</span>' : 'Sign in <span>↗</span>';
  $('#auth-switch-copy').textContent = mode === 'register' ? 'Already with USEME?' : 'New to USEME?';
  document.querySelector('[data-action="toggle-auth"]').textContent = mode === 'register' ? 'Sign in' : 'Create an account';
  $('#auth-password').autocomplete = mode === 'register' ? 'new-password' : 'current-password';
  $('#password-help').textContent = mode === 'register' ? 'Use at least 10 characters.' : 'Your account password.';
  $('#signup-role').value = role;
  renderSkillPicks();
  updateSignupFields();
  clearError('#auth-error');
  dialog.showModal();
}
function updateSignupFields() {
  const role = $('#signup-role').value;
  $('#worker-skills-wrap').classList.toggle('hidden', role !== 'worker');
  $('#business-name-wrap').classList.toggle('hidden', role !== 'business');
}
function serviceLeafCategories() {
  const parentsWithChildren = new Set(state.categories.filter((item) => item.parentId).map((item) => item.parentId));
  return state.categories.filter((item) => item.parentId || !parentsWithChildren.has(item.id));
}
function categoryStatusLabel(status) {
  return ({ AVAILABLE: 'Book now', VERIFICATION_REQUIRED: 'Provider verification required', LICENSE_REQUIRED: 'Licence / professional approval required', PARTNER_REQUIRED: 'Authorized partner required', REGION_REVIEW_REQUIRED: 'Regional approval required', CATEGORY: 'Service division', DISABLED: 'Temporarily unavailable' })[status] || 'Availability to be confirmed';
}
function renderSkillPicks() {
  const leaves = serviceLeafCategories().filter((category) => category.availabilityStatus === 'AVAILABLE');
  $('#worker-skills').innerHTML = leaves.map((category) => `<label class="skill-pick" title="${escapeHtml(categoryStatusLabel(category.availabilityStatus))}"><input type="checkbox" name="skillCategory" value="${escapeHtml(category.id)}"> <span>${escapeHtml(category.parentName ? `${category.parentName} · ` : '')}${escapeHtml(category.name)} <small>${escapeHtml(category.availabilityStatus === 'AVAILABLE' ? 'Open' : 'Gated')}</small></span></label>`).join('');
}
function registerCategoryInterest(categoryId) {
  if (!state.user) { state.pendingIntent = { type: 'category-interest', categoryId }; openAuth('login'); return; }
  api('/api/marketplace/category-interest', { method: 'POST', body: JSON.stringify({ categoryId }) })
    .then(() => toast('Interest registered. This is not a booking; we will only activate the service after its checks are complete.'))
    .catch((error) => toast(error.message));
}
function renderCategories(filter = '') {
  const normalized = filter.trim().toLowerCase();
  const childrenByParent = new Map();
  for (const category of state.categories.filter((item) => item.parentId)) {
    if (!childrenByParent.has(category.parentId)) childrenByParent.set(category.parentId, []);
    childrenByParent.get(category.parentId).push(category);
  }
  const roots = state.categories.filter((item) => !item.parentId);
  const groups = [];
  for (const root of roots) {
    const children = childrenByParent.get(root.id) || [];
    const candidates = children.length ? children : [root];
    const rootMatch = normalized && `${root.name} ${root.description}`.toLowerCase().includes(normalized);
    const visible = candidates.filter((item) => !normalized || rootMatch || `${item.name} ${item.description} ${item.searchKeywords || ''}`.toLowerCase().includes(normalized));
    if (visible.length) groups.push({ root, items: visible });
  }
  // Orphaned/legacy rows are still discoverable rather than silently disappearing.
  const known = new Set(groups.flatMap((group) => group.items.map((item) => item.id)));
  const orphans = state.categories.filter((item) => item.parentId && !state.categories.some((root) => root.id === item.parentId) && (!normalized || `${item.name} ${item.description} ${item.searchKeywords || ''}`.toLowerCase().includes(normalized)) && !known.has(item.id));
  if (orphans.length) groups.push({ root: { name: 'Other services' }, items: orphans });
  $('#category-grid').innerHTML = groups.length ? groups.map(({ root, items }) => `<section class="category-group"><div class="category-group-heading"><strong>${escapeHtml(root.name)}</strong><small>${items.length} service${items.length === 1 ? '' : 's'}</small></div><div class="category-group-grid">${items.map((category) => {
    const available = category.availabilityStatus === 'AVAILABLE';
    const action = available ? 'category' : 'category-interest';
    const status = categoryStatusLabel(category.availabilityStatus);
    return `<button class="category-card ${available ? '' : 'category-card-gated'}" data-action="${action}" data-id="${escapeHtml(category.id)}" aria-label="${escapeHtml(category.name)}: ${escapeHtml(status)}"><span class="category-icon">${escapeHtml(category.icon)}</span><strong>${escapeHtml(category.name)}</strong><small>${escapeHtml(category.description)}</small><span class="category-status ${available ? 'is-available' : 'is-gated'}">${escapeHtml(status)}</span>${!available && category.eligibilityNote ? `<small class="category-gate-note">${escapeHtml(category.eligibilityNote)}</small>` : ''}</button>`;
  }).join('')}</div></section>`).join('') : '<div class="empty-inline">No matching service found. Try another word or contact USEME support to suggest a service.</div>';
  const bookable = serviceLeafCategories().filter((category) => category.availabilityStatus === 'AVAILABLE');
  $('#booking-category').innerHTML = bookable.map((category) => `<option value="${escapeHtml(category.id)}">${escapeHtml(category.parentName ? `${category.parentName} · ${category.name}` : category.name)}</option>`).join('');
}
function renderProviders(providers = []) {
  const node = $('#provider-grid');
  node.innerHTML = providers.length ? providers.slice(0, 6).map((provider) => `<article class="provider-card"><div class="provider-avatar">${escapeHtml(initials(provider.displayName))}</div><div><strong>${escapeHtml(provider.displayName)}</strong><small>${escapeHtml(provider.headline || 'Independent service professional')} · ${Number(provider.experienceYears) || 0} yrs experience</small><small>${escapeHtml(provider.serviceNames || 'Services being added')}</small><span class="provider-tag">${Number(provider.reviewCount) > 0 ? `★ ${escapeHtml(provider.averageRating)} · ${Number(provider.reviewCount)} reviews` : 'No reviews yet'} · ${escapeHtml(provider.qualificationLevel.replaceAll('_', ' '))}</span></div></article>`).join('') : '<div class="empty-inline">Provider profiles will appear here as people join USEME. No ratings or verifications are fabricated.</div>';
}
async function loadProviders() { try { const result = await api('/api/providers'); renderProviders(result.providers); } catch { renderProviders([]); } }
const LANGUAGE_FIELD_IDS = {
  display: 'language-display',
  reading: 'language-reading',
  speaking: 'language-speaking',
  translationTarget: 'language-translation',
  voiceAssistant: 'language-voice',
  search: 'language-search',
  notifications: 'language-notifications',
  subtitles: 'language-subtitles'
};
const GUEST_PREFERENCES_KEY = 'useme.regional-preferences.v1';

function defaultGuestPreferences() {
  const locale = globalThis.USEME_I18N?.canonicalize(navigator.language || 'en-IN') || 'en-IN';
  let timeZone = 'Asia/Kolkata';
  try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || timeZone; } catch {}
  const language = locale;
  return {
    countryCode: 'IN',
    locale,
    currency: 'INR',
    timeZone,
    languageProfile: Object.fromEntries(Object.keys(LANGUAGE_FIELD_IDS).map((key) => [key, language]))
  };
}

function readGuestPreferences() {
  const defaults = defaultGuestPreferences();
  try {
    const stored = JSON.parse(localStorage.getItem(GUEST_PREFERENCES_KEY) || 'null');
    if (!stored || typeof stored !== 'object') return defaults;
    return {
      ...defaults,
      ...stored,
      languageProfile: { ...defaults.languageProfile, ...(stored.languageProfile || {}) }
    };
  } catch {
    return defaults;
  }
}

function canonicalGuestPreferences(input) {
  const canonicalLanguage = (value) => {
    try { return Intl.getCanonicalLocales(String(value || 'en').trim())[0]; }
    catch { throw new Error('Enter a valid BCP 47 language tag, such as te-IN or hi-IN.'); }
  };
  const countryCode = String(input.countryCode || '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(countryCode)) throw new Error('Enter a two-letter country code.');
  const countryName = new Intl.DisplayNames(['en'], { type: 'region' }).of(countryCode);
  if (!countryName || countryName === countryCode || countryName === 'Unknown Region') throw new Error('Choose a valid ISO 3166-1 country code.');
  const locale = canonicalLanguage(input.locale);
  if (Intl.DateTimeFormat.supportedLocalesOf([locale]).length === 0) throw new Error('This browser does not support the selected locale.');
  const currency = String(input.currency || '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error('Choose a three-letter ISO currency code.');
  try { new Intl.NumberFormat(locale, { style: 'currency', currency }).format(1); }
  catch { throw new Error('Choose a valid locale and supported currency.'); }
  let timeZone;
  try { timeZone = new Intl.DateTimeFormat('en', { timeZone: input.timeZone }).resolvedOptions().timeZone; }
  catch { throw new Error('Enter a valid IANA time zone, such as Asia/Kolkata.'); }
  const languageProfile = Object.fromEntries(Object.entries(input.languageProfile || {}).map(([key, value]) => [key, canonicalLanguage(value)]));
  return { countryCode, locale, currency, timeZone, languageProfile };
}

async function syncGuestPreferencesToAccount() {
  if (!state.user) return null;
  let guest = null;
  try { guest = JSON.parse(localStorage.getItem(GUEST_PREFERENCES_KEY) || 'null'); } catch {}
  if (guest) {
    try {
      const synced = await api('/api/me/preferences', { method: 'PATCH', body: JSON.stringify(guest) });
      localStorage.removeItem(GUEST_PREFERENCES_KEY);
      return synced.preferences;
    } catch {
      // Keep the device copy so a temporary network failure does not discard a guest's choice.
    }
  }
  return (await api('/api/me/preferences')).preferences;
}

async function openRegionalPreferences() {
  clearError('#preferences-error');
  try {
    let prefs;
    if (state.user) {
      const result = await api('/api/me/preferences');
      prefs = result.preferences;
      state.preferences = prefs;
    } else {
      prefs = readGuestPreferences();
      state.preferences = prefs;
    }
    applyUiLanguage();
    const accountNote = $('#preferences-account-note');
    if (accountNote) accountNote.textContent = state.user
      ? 'These preferences sync with your USEME account.'
      : 'No account is needed to choose a language. Guest preferences stay on this device and can sync after you sign in.';
    $('#preferences-country').value = prefs.countryCode;
    $('#preferences-locale').value = prefs.locale;
    $('#preferences-timezone').value = prefs.timeZone;
    const profile = prefs.languageProfile || {};
    for (const [key, id] of Object.entries(LANGUAGE_FIELD_IDS)) document.getElementById(id).value = profile[key] || '';
    const catalogue = await api('/api/global-markets/currencies?locale=' + encodeURIComponent(prefs.locale || 'en-IN'));
    $('#preferences-currency').innerHTML = catalogue.currencies.map((item) =>
      '<option value="' + escapeHtml(item.code) + '">' + escapeHtml(item.code) + ' — ' + escapeHtml(item.name) + ' (' + escapeHtml(item.symbol) + ')</option>'
    ).join('');
    $('#preferences-currency').value = prefs.currency;
    $('#preferences-dialog').showModal();
  } catch (error) { toast(error.message); }
}

function updateHeader() {
  const user = $('#header-user');
  const authButton = $('#auth-open');
  if (state.user) { user.textContent = state.user.displayName; user.classList.remove('hidden'); authButton.textContent = uiText('header.signout', 'Sign out'); authButton.dataset.action = 'signout'; }
  else { user.classList.add('hidden'); authButton.textContent = uiText('header.signin', 'Sign in'); authButton.dataset.action = 'auth'; }
}
async function refreshUser() {
  try { const result = await api('/api/me'); state.user = result.user; }
  catch { state.user = null; }
  if (state.user) {
    try { state.preferences = await syncGuestPreferencesToAccount(); }
    catch { state.preferences = null; }
  } else state.preferences = readGuestPreferences();
  applyUiLanguage();
}
async function ensureRole(role, businessName = '') {
  if (!state.user) { openAuth('register', role); return false; }
  if (!state.user.roles.includes(role)) {
    try { const result = await api('/api/me/roles', { method: 'POST', body: JSON.stringify({ role, businessName }) }); state.user = result.user; updateHeader(); toast(role === 'worker' ? 'Worker capability added to your account.' : 'Business capability added to your account.'); }
    catch (error) { toast(error.message); return false; }
  }
  if (state.user.activeRole !== role) {
    try { state.user = (await api('/api/me/active-role', { method: 'POST', body: JSON.stringify({ role }) })).user; updateHeader(); }
    catch (error) { toast(error.message); return false; }
  }
  return true;
}
function openBooking(categoryId = null) {
  state.pendingCategory = categoryId;
  if (categoryId) {
    const selected = state.categories.find((item) => item.id === categoryId);
    if (selected && selected.availabilityStatus !== 'AVAILABLE') { registerCategoryInterest(categoryId); return; }
  }
  if (!state.user) { state.pendingIntent = { type: 'booking', categoryId }; openAuth('login'); return; }
  if (!state.user.roles.includes('customer')) { toast('Customer access is not enabled on this account.'); return; }
  if (state.user.activeRole !== 'customer') { api('/api/me/active-role', { method: 'POST', body: JSON.stringify({ role: 'customer' }) }).then((r) => { state.user = r.user; updateHeader(); }).catch((e) => toast(e.message)); }
  if (categoryId) $('#booking-category').value = categoryId;
  clearError('#booking-error');
  $('#booking-dialog').showModal();
}
function setView(view) {
  state.view = view;
  document.querySelectorAll('.nav-link').forEach((link) => link.classList.toggle('active', link.dataset.action === view));
  if (view === 'home') { $('#app-main').classList.remove('hidden'); $('.footer').classList.remove('hidden'); if (state.user?.roles.includes('customer') && state.user.activeRole !== 'customer') api('/api/me/active-role', { method: 'POST', body: JSON.stringify({ role: 'customer' }) }).then((r) => { state.user = r.user; updateHeader(); }).catch((e) => toast(e.message)); return; }
  $('#app-main').classList.add('hidden'); $('.footer').classList.add('hidden');
  if (!state.user) { state.pendingIntent = { type: 'view', view }; openAuth('login'); state.view = 'home'; $('#app-main').classList.remove('hidden'); $('.footer').classList.remove('hidden'); return; }
  if (view === 'bookings') renderBookings();
  if (view === 'worker') renderWorker();
  if (view === 'business') renderBusiness();
}
function mountPage(title, subtitle, content) {
  let panel = $('#dynamic-page');
  if (!panel) { panel = document.createElement('section'); panel.id = 'dynamic-page'; panel.className = 'page-panel'; $('#app-main').after(panel); }
  panel.innerHTML = `<div class="eyebrow muted-eyebrow">USEME WORKSPACE</div><h1>${escapeHtml(title)}</h1><p class="page-subtitle">${escapeHtml(subtitle)}</p>${content}`;
  panel.classList.remove('hidden');
}
async function renderBookings() {
  closeConversationStream();
  mountPage('Your activity', 'Requests, quotations and jobs connected to your account.', '<div class="job-actions"><button data-action="load-notifications">Notifications</button></div><div id="notification-panel"></div><div class="activity-list" id="activity-list"><div class="panel-empty">Loading your activity…</div></div>');
  try {
    const { bookings } = await api('/api/bookings');
    const details = await Promise.all(bookings.map((booking) => api(`/api/bookings/${booking.id}`).then((result) => result.booking).catch(() => booking)));
    const paymentHistories = await Promise.all(details.map((booking) => booking.workerUserId
      ? api(`/api/bookings/${booking.id}/payments`).catch(() => null)
      : Promise.resolve(null)));
    const list = $('#activity-list');
    if (!details.length) { list.innerHTML = '<div class="panel-empty">No activity yet. Start by posting a service request or adding your skills.<br><br><button class="button button-primary" data-action="new-booking">Find a service ↗</button></div>'; return; }
    list.innerHTML = details.map((booking, bookingIndex) => {
      const isCustomer = booking.relation === 'CUSTOMER' || booking.customerName === state.user.displayName;
      const paymentData = paymentHistories[bookingIndex];
      const paymentRows = paymentData?.payments || [];
      const capturedMinor = paymentRows.filter((item) => item.status === 'CAPTURED')
        .reduce((total, item) => total + BigInt(item.amountMinor || '0'), 0n);
      const approvedMinor = typeof booking.agreedAmountMinor === 'string' && /^\d+$/.test(booking.agreedAmountMinor)
        ? BigInt(booking.agreedAmountMinor)
        : Number.isSafeInteger(booking.agreedAmountMinor) ? BigInt(booking.agreedAmountMinor) : 0n;
      const dueMinor = approvedMinor > capturedMinor ? approvedMinor - capturedMinor : 0n;
      const paymentPending = paymentRows.some((item) => ['ORDER_CREATING', 'AUTHORIZED'].includes(item.status));
      const paymentHistoryHtml = paymentData && paymentRows.length
        ? `<div class="payment-history">${paymentRows.map((item) => `<small>Online payment · ${escapeHtml(item.status.replaceAll('_', ' '))} · ${formatMoney(item.amountMinor, item.currency)}</small>`).join('')}</div>`
        : '';
      const paymentAction = isCustomer && paymentData && booking.workerUserId && booking.status !== 'CANCELLED' && approvedMinor > 0n
        ? (paymentPending
          ? '<small class="payment-note">A payment attempt is awaiting provider confirmation. Refresh before retrying.</small>'
          : booking.currency === 'INR' && dueMinor > 0n && paymentData.onlineCheckoutAvailable === true
          ? `<div class="job-actions payment-actions"><span class="payment-due">Remaining approved amount: <strong>${formatMoney(dueMinor, 'INR')}</strong></span><button class="button button-primary" data-action="pay-booking" data-booking="${booking.id}" data-title="${escapeHtml(booking.title)}">Pay securely with Razorpay</button></div>`
          : booking.currency === 'INR' && dueMinor > 0n && paymentData.onlineCheckoutAvailable !== true
            ? '<small class="payment-note">Online payment is not configured at the moment. No payment has been taken.</small>'
            : booking.currency !== 'INR' && dueMinor > 0n
            ? '<small class="payment-note">Online payment is not enabled for this currency. No conversion is performed.</small>'
            : dueMinor === 0n ? '<small class="payment-note">Approved booking amount fully captured.</small>' : '')
        : '';
      const offers = (booking.offers || []).filter((offer) => offer.status === 'PENDING');
      const offerHtml = isCustomer && offers.length ? `<div class="offer-list">${offers.map((offer) => `<div class="offer-chip"><div><strong>${escapeHtml(offer.workerName)} · ${formatMoney(offer.amountMinor ?? offer.amountPaise, offer.currency || booking.currency || 'INR')}</strong>${(offer.lineItems || []).map((line) => `<small class="quote-line">${escapeHtml(line.description)} · ${formatMoney(line.amountMinor ?? line.amountPaise, offer.currency || booking.currency || 'INR')}</small>`).join('')}<small>${formatEstimate(offer) ? `${escapeHtml(formatEstimate(offer))} · ` : ''}${escapeHtml(offer.message || 'No additional note.')}</small></div><button data-action="select-offer" data-booking="${booking.id}" data-offer="${offer.id}">Choose quote</button></div>`).join('')}</div>` : '';
      const nextStatus = ({ CONFIRMED: 'EN_ROUTE', EN_ROUTE: 'ARRIVED', ARRIVED: 'INSPECTION', INSPECTION: 'IN_PROGRESS', IN_PROGRESS: 'COMPLETED' })[booking.status];
      const workerActions = !isCustomer && (nextStatus || ['ARRIVED','INSPECTION','IN_PROGRESS'].includes(booking.status)) ? `<div class="job-actions">${nextStatus ? `<button data-action="job-status" data-booking="${booking.id}" data-status="${nextStatus}">Mark ${nextStatus.replaceAll('_', ' ').toLowerCase()}</button>` : ''}${['ARRIVED','INSPECTION','IN_PROGRESS'].includes(booking.status) ? `<button data-action="request-change" data-booking="${booking.id}" data-currency="${escapeHtml(booking.currency || 'INR')}">Propose additional work</button>` : ''}${!['IN_PROGRESS'].includes(booking.status) ? `<button data-action="job-status" data-booking="${booking.id}" data-status="CANCELLED">Cancel</button>` : ''}</div>` : '';
      const cancelAction = isCustomer && ['REQUESTED', 'OFFERS_RECEIVED', 'CONFIRMED', 'EN_ROUTE', 'ARRIVED', 'INSPECTION', 'AWAITING_APPROVAL', 'IN_PROGRESS'].includes(booking.status) ? `<div class="job-actions"><button data-action="job-status" data-booking="${booking.id}" data-status="CANCELLED">Cancel request</button></div>` : '';
      const pendingChange = (booking.changeRequests || []).find((request) => request.status === 'PENDING');
      const changeHtml = pendingChange ? `<div class="offer-chip"><span><strong>Additional work:</strong> ${escapeHtml(pendingChange.description)} · ${formatMoney(pendingChange.additionalAmountMinor ?? pendingChange.additionalAmountPaise, pendingChange.currency || booking.currency || 'INR')}</span>${isCustomer ? `<button data-action="respond-change" data-decision="APPROVE" data-booking="${booking.id}" data-change="${pendingChange.id}">Approve</button><button data-action="respond-change" data-decision="REJECT" data-booking="${booking.id}" data-change="${pendingChange.id}">Reject</button>` : '<span class="status-pill">Awaiting customer</span>'}</div>` : '';
      const reviews = (booking.reviews || []).map((review) => `<small>★ ${review.overallRating}/5 · ${escapeHtml(review.reviewerName)}: ${escapeHtml(review.comment || 'Rating submitted')}</small>`).join('');
      const attachments = renderEvidenceGallery(booking.attachments || []);
      const privateCall = booking.workerUserId && ['CONFIRMED','EN_ROUTE','ARRIVED','INSPECTION','AWAITING_APPROVAL','IN_PROGRESS'].includes(booking.status) ? `<div class="job-actions"><button data-action="private-call" data-booking="${booking.id}">Call through USEME · number hidden</button></div>` : '';
      const chatAction = booking.workerName && booking.relation !== 'QUOTED' ? `<div class="job-actions"><button data-action="open-conversation" data-booking="${booking.id}" data-title="${escapeHtml(booking.title)}">Open private messages</button></div>` : '';
      const reviewedByMe = (booking.reviews || []).some((review) => review.reviewerUserId === state.user.id);
      const reviewForm = booking.status === 'COMPLETED' && !reviewedByMe ? `<form class="review-form opportunity-form" data-booking="${booking.id}"><select name="rating" required><option value="">Rate the experience</option><option value="5">5 — Excellent</option><option value="4">4 — Good</option><option value="3">3 — Okay</option><option value="2">2 — Poor</option><option value="1">1 — Very poor</option></select><input name="comment" placeholder="Optional feedback" maxlength="2000"><button type="submit">Submit review</button></form>` : '';
      return `<article class="activity-card"><div><strong>${escapeHtml(booking.title)}</strong><small>${escapeHtml(booking.categoryName)} · ${escapeHtml(booking.serviceAddress || 'Address private')} · ${new Date(booking.createdAt).toLocaleDateString('en-IN')}</small>${booking.workerName ? `<small>Assigned provider: ${escapeHtml(booking.workerName)}</small>` : ''}${offerHtml}${changeHtml}${attachments}${privateCall}${chatAction}${paymentHistoryHtml}${paymentAction}${reviews}${workerActions}${cancelAction}${reviewForm}</div><span class="status-pill">${escapeHtml(booking.status.replaceAll('_', ' '))}</span></article>`;
    }).join('');
  } catch (error) { $('#activity-list').innerHTML = `<div class="panel-empty">${escapeHtml(error.message)}</div>`; }
}
let razorpayCheckoutLoadPromise = null;

async function ensureRazorpayCheckout() {
  if (typeof window.Razorpay === 'function') return;
  if (!razorpayCheckoutLoadPromise) {
    razorpayCheckoutLoadPromise = new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-useme-razorpay="true"]');
      const script = existing || document.createElement('script');
      const timer = setTimeout(() => reject(new Error('Razorpay Checkout could not be loaded. Please retry.')), 15000);
      script.onload = () => {
        clearTimeout(timer);
        if (typeof window.Razorpay === 'function') resolve();
        else reject(new Error('Razorpay Checkout loaded without its payment interface.'));
      };
      script.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Razorpay Checkout could not be loaded.'));
      };
      if (!existing) {
        script.src = 'https://checkout.razorpay.com/v1/checkout.js';
        script.async = true;
        script.referrerPolicy = 'strict-origin-when-cross-origin';
        script.dataset.usemeRazorpay = 'true';
        document.head.appendChild(script);
      }
    }).catch((error) => {
      document.querySelector('script[data-useme-razorpay="true"]')?.remove();
      razorpayCheckoutLoadPromise = null;
      throw error;
    });
  }
  await razorpayCheckoutLoadPromise;
}

async function startBookingPayment(bookingId, title, button) {
  if (button) { button.disabled = true; button.textContent = 'Preparing secure checkout…'; }
  try {
    await ensureRazorpayCheckout();
    const randomId = globalThis.crypto?.randomUUID?.()
      || (Date.now().toString(36) + Math.random().toString(36).slice(2, 14));
    const { order } = await api(`/api/bookings/${bookingId}/payments/razorpay-order`, {
      method: 'POST',
      body: JSON.stringify({ idempotencyKey: 'web:' + bookingId + ':' + randomId })
    });
    const checkout = new window.Razorpay({
      key: order.keyId,
      amount: String(order.amount),
      currency: order.currency,
      name: 'USEME',
      description: String(title || 'Approved service booking').slice(0, 120),
      order_id: order.orderId,
      handler: async (response) => {
        try {
          const verification = await api(`/api/bookings/${bookingId}/payments/razorpay/verify`, {
            method: 'POST',
            body: JSON.stringify({
              paymentId: response.razorpay_payment_id,
              signature: response.razorpay_signature
            })
          });
          toast(verification.captured
            ? 'Payment capture verified.'
            : 'Checkout signature verified. Final payment status awaits the provider capture webhook.');
          await renderBookings();
        } catch (error) {
          toast('Checkout returned a response, but USEME could not verify it yet. Do not retry until payment history is refreshed. ' + error.message);
        }
      },
      modal: { ondismiss: () => toast('Checkout closed. Payment is not confirmed unless the provider verifies capture.') },
      theme: { color: '#735cf4' }
    });
    checkout.on('payment.failed', () => toast('The payment attempt failed or was not completed. Refresh payment history before trying again.'));
    checkout.open();
  } catch (error) {
    toast(error.message);
  } finally {
    if (button) { button.disabled = false; button.textContent = 'Pay securely with Razorpay'; }
  }
}

function closeConversationStream() {
  if (state.activeConversationStream) {
    state.activeConversationStream.close();
    state.activeConversationStream = null;
  }
  state.activeConversation = null;
}

async function refreshConversationMessages(bookingId = state.activeConversation) {
  if (!bookingId || bookingId !== state.activeConversation) return;
  const result = await api(`/api/bookings/${bookingId}/conversation/messages?limit=50`);
  if (bookingId !== state.activeConversation) return;
  const list = $('#conversation-messages');
  if (list) {
    list.innerHTML = result.messages.length ? result.messages.map((message) => {
      const own = message.senderUserId === state.user?.id;
      return `<article class="conversation-message ${own ? 'conversation-message-own' : ''}"><strong>${own ? 'You' : escapeHtml(message.senderName)}</strong><p>${escapeHtml(message.body)}</p><small>${new Date(message.createdAt).toLocaleString()}</small></article>`;
    }).join('') : '<div class="panel-empty">No messages yet. Start the conversation with the assigned participant.</div>';
  }
  await api(`/api/bookings/${bookingId}/conversation/read`, { method: 'PATCH' });
}

async function openBookingConversation(bookingId, title) {
  closeConversationStream();
  state.activeConversation = bookingId;
  let panel = $('#booking-conversation');
  if (!panel) {
    panel = document.createElement('section');
    panel.id = 'booking-conversation';
    panel.className = 'booking-conversation';
    $('#dynamic-page').append(panel);
  }
  panel.innerHTML = `<div class="conversation-heading"><div><div class="eyebrow muted-eyebrow">PRIVATE BOOKING CHAT</div><h2>${escapeHtml(title || 'Booking conversation')}</h2><p>Only the customer and assigned worker can read these messages.</p></div><button class="button button-outline" data-action="close-conversation">Close</button></div><div id="conversation-messages" class="conversation-messages"><div class="panel-empty">Opening private conversation…</div></div><div class="conversation-compose"><textarea id="conversation-draft" maxlength="4000" placeholder="Write a message to the assigned participant…" rows="3"></textarea><div class="job-actions"><button data-action="refresh-conversation">Refresh messages</button><button class="button button-primary" data-action="send-conversation" data-booking="${bookingId}">Send message</button></div></div><small class="conversation-disclosure">Do not send passwords, payment credentials or identity documents.</small>`;
  try {
    await api(`/api/bookings/${bookingId}/conversation`);
    await refreshConversationMessages(bookingId);
    if (typeof EventSource === 'function') {
      const stream = new EventSource(`/api/bookings/${bookingId}/conversation/stream`);
      stream.onmessage = () => { void refreshConversationMessages(bookingId).catch(() => undefined); };
      stream.onerror = () => { stream.close(); if (state.activeConversationStream === stream) state.activeConversationStream = null; };
      state.activeConversationStream = stream;
    }
  } catch (error) {
    const list = $('#conversation-messages');
    if (list) list.innerHTML = `<div class="panel-empty">${escapeHtml(error.message)}</div>`;
  }
  panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function sendConversationMessage(bookingId) {
  if (!bookingId || bookingId !== state.activeConversation) return;
  const input = $('#conversation-draft');
  const body = input?.value.trim() || '';
  if (!body) { toast('Write a message first.'); return; }
  if (body.length > 4000) { toast('Messages must be 4,000 characters or fewer.'); return; }
  const button = document.querySelector('[data-action="send-conversation"]');
  if (button) { button.disabled = true; button.textContent = 'Sending…'; }
  try {
    const dedupeKey = 'web:' + Date.now() + ':' + Math.random().toString(36).slice(2, 12);
    await api(`/api/bookings/${bookingId}/conversation/messages`, { method: 'POST', body: JSON.stringify({ body, dedupeKey }) });
    if (input) input.value = '';
    await refreshConversationMessages(bookingId);
  } finally {
    if (button) { button.disabled = false; button.textContent = 'Send message'; }
  }
}

async function loadNotifications() {
  const panel = $('#notification-panel');
  if (!panel) return;
  panel.innerHTML = '<div class="panel-empty">Loading notifications…</div>';
  try {
    const [inbox, count] = await Promise.all([
      api('/api/notifications?limit=50'),
      api('/api/notifications/unread-count')
    ]);
    const title = `<div class="notification-heading"><h3>Notifications</h3><span>${count.unreadCount} unread</span></div>`;
    panel.innerHTML = title + (inbox.notifications.length ? inbox.notifications.map((item) => `<article class="notification-item"><div><strong>${escapeHtml(item.templateKey.replaceAll('_', ' ').toLowerCase())}</strong><small>${new Date(item.createdAt).toLocaleString()}</small></div>${item.readAt ? '<span class="notification-read">Read</span>' : `<button data-action="mark-notification-read" data-notification="${item.id}">Mark read</button>`}</article>`).join('') : '<div class="panel-empty">No notifications yet.</div>');
  } catch (error) {
    panel.innerHTML = `<div class="panel-empty">${escapeHtml(error.message)}</div>`;
  }
}

async function renderWorker() {
  if (!(await ensureRole('worker'))) return;
  mountPage('Your skills. Your opportunities.', 'Choose the work you want, quote clearly, and build a real work history.', `<div class="admin-panel-card"><h3>Your service profile</h3><form id="worker-profile-form"><label class="form-label">Profile headline</label><input class="form-input" name="headline" maxlength="100" value="${escapeHtml(state.user.workerProfile?.headline || 'Independent service professional')}"><label class="form-label">About your experience</label><textarea class="form-input" name="bio" rows="2" maxlength="1000" placeholder="Tell customers about your practical experience.">${escapeHtml(state.user.workerProfile?.bio || '')}</textarea><label class="form-label">Years of experience</label><input class="form-input" name="experienceYears" type="number" min="0" max="80" value="${Number(state.user.workerProfile?.experienceYears) || 0}"><label class="form-label">Services you provide</label><div class="skill-picks">${serviceLeafCategories().filter((c) => c.availabilityStatus === 'AVAILABLE').map((c) => `<label class="skill-pick"><input type="checkbox" name="profileCategory" value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</label>`).join('')}</div><button class="button button-primary" type="submit">Save my profile</button></form></div><div class="section-heading" style="margin-top:35px"><div><div class="eyebrow muted-eyebrow">MATCHED REQUESTS</div><h2>Work opportunities</h2><p>Requests in categories you offer. Only real posted requests are shown.</p></div></div><div id="opportunity-list" class="activity-list"><div class="panel-empty">Finding suitable requests…</div></div>`);
  try {
    const data = await api('/api/worker/opportunities');
    const jobs = await Promise.all(data.opportunities.map(async (job) => ({ ...job, attachments: (await api(`/api/bookings/${job.id}/attachments`).catch(() => ({ attachments: [] }))).attachments || [] })));
    $('#opportunity-list').innerHTML = jobs.length ? jobs.map((job) => {
      const evidence = renderEvidenceGallery(job.attachments);
      return `<article class="activity-card"><div><strong>${escapeHtml(job.title)}</strong><small>${escapeHtml(job.categoryName)} · ${escapeHtml(job.serviceAddress)} · ${escapeHtml(job.urgency)} priority</small><small>${escapeHtml(job.description || 'No additional details supplied.')}</small>${evidence}<form class="opportunity-form" data-booking="${job.id}" data-currency="${escapeHtml(job.currency || 'INR')}"><strong class="quote-form-title">Itemise your quote (${escapeHtml(job.currency || 'INR')})</strong><label>Inspection / visit <input name="inspection" type="number" min="0" step="${1 / (10 ** currencyPrecision(job.currency || 'INR'))}" placeholder="0.00"></label><label>Labour / service <input name="labour" type="number" min="0" step="${1 / (10 ** currencyPrecision(job.currency || 'INR'))}" placeholder="0.00"></label><label>Parts / materials <input name="parts" type="number" min="0" step="${1 / (10 ** currencyPrecision(job.currency || 'INR'))}" placeholder="0.00"></label><label>Travel <input name="travel" type="number" min="0" step="${1 / (10 ** currencyPrecision(job.currency || 'INR'))}" placeholder="0.00"></label><label>Tax / other charges <input name="other" type="number" min="0" step="${1 / (10 ** currencyPrecision(job.currency || 'INR'))}" placeholder="0.00"></label><div class="time-range-inputs"><label>Minimum minutes <input name="minutesMin" type="number" min="1" max="10080" placeholder="e.g. 45"></label><label>Maximum minutes <input name="minutesMax" type="number" min="1" max="10080" placeholder="e.g. 90"></label></div><small class="muted-note">Give a realistic range. Explain uncertainty; final duration can change after inspection.</small><input name="message" maxlength="1000" placeholder="Explain scope, exclusions or charges"><button type="submit">Send itemised quote</button></form></div><span class="status-pill">${job.offerCount} quote(s)</span></article>`;
    }).join('') : '<div class="panel-empty">No requests match the service categories on your profile yet. Add your skills above or check back as new requests arrive.</div>';
    const existing = await api('/api/me');
    state.user = existing.user;
    if (state.user.workerProfile) {
      $('#worker-profile-form [name="headline"]').value = state.user.workerProfile.headline || '';
      $('#worker-profile-form [name="bio"]').value = state.user.workerProfile.bio || '';
      $('#worker-profile-form [name="experienceYears"]').value = state.user.workerProfile.experienceYears || 0;
      for (const categoryId of state.user.workerProfile.categoryIds || []) { const checkbox = [...document.querySelectorAll('[name="profileCategory"]')].find((item) => item.value === categoryId); if (checkbox) checkbox.checked = true; }
    }
  } catch (error) { $('#opportunity-list').innerHTML = `<div class="panel-empty">${escapeHtml(error.message)}</div>`; }
}
function renderBusiness() {
  const businesses = state.user.businesses || [];
  mountPage('Business, connected.', 'A single company workspace for service requests and your people.', `<div class="admin-panel-card"><h3>Your organizations</h3>${businesses.length ? businesses.map((b) => `<div class="activity-card"><div><strong>${escapeHtml(b.name)}</strong><small>${escapeHtml(b.membershipRole)} · ${escapeHtml(b.status)}</small></div><span class="status-pill">${escapeHtml(b.status)}</span></div>`).join('') : '<div class="panel-empty">No company workspace is linked to this account yet.</div>'}<button class="button button-primary" data-action="add-business">Register a business</button></div><div class="admin-panel-card"><h3>Business tools</h3><p class="page-subtitle">Team invitations, workforce assignment, recurring contracts, fleet controls and company invoicing are planned modules. They are not active in this first release.</p></div>`);
}
async function reloadBookings() { if (state.view === 'bookings') await renderBookings(); if (state.view === 'worker') await renderWorker(); }

document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const action = button.dataset.action;
  try {
    if (action === 'home') { setView('home'); $('#dynamic-page')?.classList.add('hidden'); }
    if (action === 'bookings') setView('bookings');
    if (action === 'worker') setView('worker');
    if (action === 'business') setView('business');
    if (action === 'auth') openAuth('login');
    if (action === 'preferences') await openRegionalPreferences();
    if (action === 'join-worker') { if (state.user) { if (await ensureRole('worker')) setView('worker'); } else openAuth('register', 'worker'); }
    if (action === 'add-business') { if (state.user) { const name = prompt('Business name'); if (name && await ensureRole('business', name)) { await refreshUser(); setView('business'); } } }
    if (action === 'new-booking') openBooking();
    if (action === 'category') openBooking(button.dataset.id);
    if (action === 'category-interest') registerCategoryInterest(button.dataset.id);
    if (action === 'close-modal') button.closest('dialog')?.close();
    if (action === 'toggle-auth') openAuth(state.authMode === 'login' ? 'register' : 'login', $('#signup-role').value);
    if (action === 'menu') $('.desktop-nav').classList.toggle('open');
    if (action === 'all-categories') { renderCategories(''); $('#services').scrollIntoView({ behavior: 'smooth' }); }
    if (action === 'providers') { await loadProviders(); $('#providers').scrollIntoView({ behavior: 'smooth' }); }
    if (action === 'search') { state.filter = $('#service-search').value; renderCategories(state.filter); $('#services').scrollIntoView({ behavior: 'smooth' }); }
    if (action === 'signout') { await api('/api/auth/logout', { method: 'POST', body: '{}' }); state.user = null; state.preferences = null; applyUiLanguage(); toast('You have signed out.'); setView('home'); $('#dynamic-page')?.classList.add('hidden'); }
    if (action === 'ai-improve-request') {
      const description = $('#booking-description').value.trim();
      if (!description) { toast('Describe the service issue first.'); return; }
      if (!$('#booking-ai-consent').checked) { toast('Tick the AI-processing consent box before using AI assistance.'); return; }
      const button = event.target.closest('[data-action="ai-improve-request"]');
      if (button) { button.disabled = true; button.textContent = 'Preparing suggestion…'; }
      try {
        const result = await api('/api/ai/assist', {
          method: 'POST',
          body: JSON.stringify({
            task: 'SERVICE_REQUEST_DRAFT',
            text: description,
            aiProcessingConsent: true
          })
        });
        $('#booking-description').value = result.assistance.outputText;
        $('#ai-assist-note').textContent = 'AI suggestion inserted. Review every detail and edit it before sending your request.';
        toast('Suggestion ready. Please review it before sending.');
      } finally {
        if (button) { button.disabled = false; button.textContent = 'Improve request wording with AI'; }
      }
    }
    if (action === 'pay-booking') await startBookingPayment(button.dataset.booking, button.dataset.title, button);
    if (action === 'open-conversation') await openBookingConversation(button.dataset.booking, button.dataset.title);
    if (action === 'close-conversation') { closeConversationStream(); $('#booking-conversation')?.remove(); }
    if (action === 'refresh-conversation') await refreshConversationMessages();
    if (action === 'send-conversation') await sendConversationMessage(button.dataset.booking);
    if (action === 'load-notifications') await loadNotifications();
    if (action === 'mark-notification-read') { await api(`/api/notifications/${button.dataset.notification}/read`, { method: 'PATCH' }); await loadNotifications(); }
    if (action === 'private-call') {
      const result = await api(`/api/bookings/${button.dataset.booking}/calls`, { method: 'POST', body: JSON.stringify({}) });
      toast(`Private call requested. USEME call reference ${result.call.sessionId.slice(0, 8)}. Personal numbers stay hidden.`);
    }
    if (action === 'select-offer') { await api(`/api/bookings/${button.dataset.booking}/select-offer`, { method: 'POST', body: JSON.stringify({ offerId: button.dataset.offer }) }); toast('Quotation accepted. The provider is assigned.'); await reloadBookings(); }
    if (action === 'job-status') { await api(`/api/bookings/${button.dataset.booking}/status`, { method: 'POST', body: JSON.stringify({ status: button.dataset.status }) }); toast(`Booking updated: ${button.dataset.status.replaceAll('_', ' ').toLowerCase()}.`); await reloadBookings(); }
    if (action === 'request-change') {
      const description = prompt('Describe the additional work that the customer must approve.');
      if (!description) return;
      const currency = button.dataset.currency || 'INR';
      let additionalAmountMinor;
      try { additionalAmountMinor = parseMoneyInputToMinorUnits(prompt('Additional amount in ' + currency + ' (decimal amount):'), currency); }
      catch (error) { toast(error.message); return; }
      await api(`/api/bookings/${button.dataset.booking}/change-requests`, { method: 'POST', body: JSON.stringify({ description, additionalAmountMinor, currency }) });
      toast('Additional work sent for customer approval.'); await reloadBookings();
    }
    if (action === 'respond-change') {
      await api(`/api/bookings/${button.dataset.booking}/change-requests/${button.dataset.change}/respond`, { method: 'POST', body: JSON.stringify({ decision: button.dataset.decision }) });
      toast(button.dataset.decision === 'APPROVE' ? 'Additional work approved; agreed amount updated.' : 'Additional work rejected; original scope retained.'); await reloadBookings();
    }
  } catch (error) { toast(error.message); }
});

$('#signup-role').addEventListener('change', updateSignupFields);
$('#auth-form').addEventListener('submit', async (event) => {
  event.preventDefault(); clearError('#auth-error');
  const email = $('#auth-email').value.trim(); const password = $('#auth-password').value;
  try {
    if (state.authMode === 'register') {
      const role = $('#signup-role').value;
      const payload = { email, password, displayName: $('#signup-name').value.trim(), phone: $('#signup-phone').value.trim() || undefined, role, businessName: $('#signup-business').value.trim() || undefined, termsAccepted: $('#signup-terms').checked, privacyAccepted: $('#signup-privacy').checked, communityGuidelinesAccepted: $('#signup-community').checked };
      const result = await api('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) });
      state.user = result.user;
      if (role === 'worker') {
        const categoryIds = [...document.querySelectorAll('[name="skillCategory"]:checked')].map((node) => node.value);
        await api('/api/worker/profile', { method: 'PUT', body: JSON.stringify({ headline: 'Independent service professional', experienceYears: 0, categoryIds }) });
        await refreshUser();
      }
      toast('Your USEME account is ready.');
    } else {
      const result = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
      state.user = result.user; toast(`Welcome back, ${state.user.displayName}.`);
    }
    try { state.preferences = await syncGuestPreferencesToAccount(); } catch { state.preferences = null; }
    $('#auth-dialog').close(); updateHeader();
    const intent = state.pendingIntent; state.pendingIntent = null;
    if (intent?.type === 'booking') { openBooking(intent.categoryId); return; }
    if (intent?.type === 'category-interest') { registerCategoryInterest(intent.categoryId); return; }
    if (intent?.type === 'preferences') { await openRegionalPreferences(); return; }
    if (intent?.type === 'view') { setView(intent.view); return; }
    if (state.user.activeRole === 'worker') setView('worker'); else if (state.user.activeRole === 'business') setView('business'); else setView('home');
  } catch (error) { showError('#auth-error', error.message); }
});
$('#preferences-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  clearError('#preferences-error');
  const languageProfile = Object.fromEntries(Object.entries(LANGUAGE_FIELD_IDS).map(([key, id]) => [key, document.getElementById(id).value.trim()]));
  const payload = {
    countryCode: $('#preferences-country').value.trim(),
    locale: $('#preferences-locale').value.trim(),
    currency: $('#preferences-currency').value,
    timeZone: $('#preferences-timezone').value.trim(),
    languageProfile
  };
  try {
    if (state.user) {
      const result = await api('/api/me/preferences', { method: 'PATCH', body: JSON.stringify(payload) });
      state.preferences = result.preferences;
    } else {
      state.preferences = canonicalGuestPreferences(payload);
      try { localStorage.setItem(GUEST_PREFERENCES_KEY, JSON.stringify(state.preferences)); }
      catch { toast('Language changed for this session, but this browser did not allow device storage.'); }
    }
    applyUiLanguage();
    $('#preferences-dialog').close();
    toast(state.user
      ? 'Preferences saved to your account. Transaction currencies are unchanged; no FX conversion was performed.'
      : 'Preferences saved on this device. Sign in later to sync them with your USEME account.');
  } catch (error) { showError('#preferences-error', error.message); }
});
$('#booking-form').addEventListener('submit', async (event) => {
  event.preventDefault(); clearError('#booking-error');
  const formElement = event.currentTarget;
  const submitButton = formElement.querySelector('[type="submit"]');
  const originalLabel = submitButton.innerHTML;
  const selectedFiles = [...($('#booking-files')?.files || [])];
  if (selectedFiles.length > 6) { showError('#booking-error', 'Choose no more than six attachments.'); return; }
  if (selectedFiles.filter((file) => file.type.startsWith('image/')).length > 5 || selectedFiles.filter((file) => file.type.startsWith('video/')).length > 1) {
    showError('#booking-error', 'Choose up to five photos and one short video.'); return;
  }
  try {
    submitButton.disabled = true;
    let bookingId = state.pendingUploadBookingId;
    if (!bookingId) {
      const form = new FormData(formElement);
      const payload = Object.fromEntries(form.entries());
      const result = await api('/api/bookings', { method: 'POST', body: JSON.stringify(payload) });
      bookingId = result.booking.id;
      state.pendingUploadBookingId = bookingId;
      state.pendingUploadRemainingFiles = [...selectedFiles];
      state.pendingUploadOptions = { shareWithProviders: $('#booking-share-evidence').checked, evidenceNote: $('#booking-evidence-note').value.trim().slice(0, 240) };
      $('#booking-files').disabled = true;
      $('#booking-share-evidence').disabled = true;
      $('#booking-evidence-note').disabled = true;
    }
    const uploadOptions = state.pendingUploadOptions || { shareWithProviders: $('#booking-share-evidence').checked, evidenceNote: $('#booking-evidence-note').value.trim().slice(0, 240) };
    if (!state.pendingUploadRemainingFiles) state.pendingUploadRemainingFiles = [...selectedFiles];
    let uploaded = 0;
    while (state.pendingUploadRemainingFiles.length) {
      const file = state.pendingUploadRemainingFiles[0];
      await uploadEvidence(bookingId, file, uploadOptions.shareWithProviders, uploadOptions.evidenceNote);
      state.pendingUploadRemainingFiles = state.pendingUploadRemainingFiles.slice(1);
      uploaded += 1;
    }
    state.pendingUploadBookingId = null;
    state.pendingUploadRemainingFiles = null;
    state.pendingUploadOptions = null;
    $('#booking-files').disabled = false;
    $('#booking-share-evidence').disabled = false;
    $('#booking-evidence-note').disabled = false;
    $('#booking-dialog').close(); formElement.reset(); renderEvidenceSelection();
    toast(uploaded ? `Request posted with ${uploaded} attachment${uploaded === 1 ? '' : 's'}.` : 'Your request has been posted. Providers can now send quotations.');
    setView('bookings');
  } catch (error) {
    if (state.pendingUploadBookingId) {
      showError('#booking-error', `Your service request has been created. Attachment upload did not finish: ${error.message} Press the same button again to retry the attachments; a duplicate request will not be created.`);
      submitButton.innerHTML = 'Retry attachment upload ↻';
    } else {
      showError('#booking-error', error.message);
    }
  } finally {
    submitButton.disabled = false;
    if (!state.pendingUploadBookingId) submitButton.innerHTML = originalLabel;
  }
});
$('#booking-files').addEventListener('change', renderEvidenceSelection);

document.addEventListener('submit', async (event) => {
  const form = event.target;
  if (form.matches('#worker-profile-form')) {
    event.preventDefault();
    const data = new FormData(form);
    const payload = { headline: data.get('headline'), bio: data.get('bio'), experienceYears: Number(data.get('experienceYears')), categoryIds: [...form.querySelectorAll('[name="profileCategory"]:checked')].map((item) => item.value) };
    try { await api('/api/worker/profile', { method: 'PUT', body: JSON.stringify(payload) }); await refreshUser(); toast('Your worker profile is saved.'); await renderWorker(); }
    catch (error) { toast(error.message); }
  }
  if (form.matches('.review-form')) {
    event.preventDefault(); const data = new FormData(form);
    try { await api(`/api/bookings/${form.dataset.booking}/reviews`, { method: 'POST', body: JSON.stringify({ overallRating: Number(data.get('rating')), comment: data.get('comment') }) }); toast('Thank you. Your review has been published.'); await renderBookings(); }
    catch (error) { toast(error.message); }
  }
  if (form.matches('.opportunity-form')) {
    event.preventDefault();
    const data = new FormData(form);
    const lineSpecs = [ ['INSPECTION', 'Inspection / visit', 'inspection'], ['LABOUR', 'Labour / service', 'labour'], ['PARTS', 'Parts / materials', 'parts'], ['TRAVEL', 'Travel', 'travel'], ['OTHER', 'Tax / other charges', 'other'] ];
    const lineItems = [];
    for (const [itemType, label, field] of lineSpecs) {
      const raw = String(data.get(field) ?? '').trim();
      if (!raw) continue;
      let amountMinor;
      try { amountMinor = parseMoneyInputToMinorUnits(raw, form.dataset.currency || 'INR'); }
      catch (error) { toast(label + ': ' + error.message); return; }
      if (amountMinor > 0) lineItems.push({ itemType, description: label, amountMinor, currency: form.dataset.currency || 'INR' });
    }
    if (!lineItems.length) { toast('Add at least one priced quotation line.'); return; }
    const minMinutes = String(data.get('minutesMin') || '').trim();
    const maxMinutes = String(data.get('minutesMax') || '').trim();
    if (Boolean(minMinutes) !== Boolean(maxMinutes)) { toast('Enter both minimum and maximum time, or leave both blank.'); return; }
    const timeEstimate = minMinutes ? { estimatedMinMinutes: Number(minMinutes), estimatedMaxMinutes: Number(maxMinutes) } : {};
    try { await api(`/api/bookings/${form.dataset.booking}/offers`, { method: 'POST', body: JSON.stringify({ currency: form.dataset.currency || 'INR', lineItems, ...timeEstimate, message: data.get('message') }) }); toast('Your itemised quotation has been sent.'); await renderWorker(); }
    catch (error) { toast(error.message); }
  }
});
$('#service-search').addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); state.filter = event.target.value; renderCategories(state.filter); $('#services').scrollIntoView({ behavior: 'smooth' }); } });

async function boot() {
  applyUiLanguage();
  const year = $('#year'); if (year) year.textContent = new Date().getFullYear();
  try { state.categories = (await api('/api/marketplace/categories')).categories; renderCategories(); renderSkillPicks(); }
  catch (error) { $('#category-grid').innerHTML = `<div class="empty-inline">Service catalog unavailable: ${escapeHtml(error.message)}</div>`; }
  await refreshUser();
  await loadProviders();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('/sw.js').catch(() => {});
}
boot();
