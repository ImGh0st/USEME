const $ = (selector) => document.querySelector(selector);
const setStatus = (node, message) => { node.textContent = message; node.classList.remove('hidden'); };
$('#ip-report-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const out = $('#ip-report-status'); out.classList.remove('hidden'); out.textContent = 'Submitting…';
  const payload = Object.fromEntries(new FormData(form).entries());
  payload.isAuthorizedAgent = $('#authorized-agent').checked;
  payload.authorityConfirmed = $('#authority-confirmed').checked;
  payload.goodFaithConfirmed = $('#good-faith-confirmed').checked;
  payload.accuracyConfirmed = $('#accuracy-confirmed').checked;
  try {
    const response = await fetch('/api/content-rights/reports', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-USEME-Client': 'web' }, body: JSON.stringify(payload) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Could not submit this report.');
    form.reset(); setStatus(out, `Report received. Reference: ${data.report.referenceCode}\nStatus: ${data.report.status}\nNo content was automatically removed. Keep this reference for follow-up.`);
  } catch (error) { setStatus(out, error.message); }
});
$('#check-report').addEventListener('click', async () => {
  const reference = $('#report-reference').value.trim(); const out = $('#ip-status-result');
  if (!reference) { setStatus(out, 'Enter the report reference code.'); return; }
  try {
    const response = await fetch(`/api/content-rights/reports/${encodeURIComponent(reference)}`, { credentials: 'same-origin' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Report not found.');
    setStatus(out, `Status: ${data.report.status}\nAction: ${data.report.actionTaken}\nLast updated: ${new Date(data.report.updatedAt).toLocaleString()}`);
  } catch (error) { setStatus(out, error.message); }
});
$('#authorized-agent').addEventListener('change', (event) => { $('#agent-relationship').required = event.currentTarget.checked; });
