import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const timestamp = new Date().toISOString();
const id = timestamp.replace(/[:.]/g, '-');
const output = path.join(root, 'reports/deployments', id);

fs.mkdirSync(output, { recursive: true });

const results = {
  application: 'USEME',
  stage: 'Release Verification',
  timestamp,
  hostname: os.hostname(),
  platform: process.platform,
  node: process.version,
  branch: '',
  commit: '',
  checks: [],
  summary: {},
  deploymentAuthorized: false
};

function check(name, command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    timeout: 300000
  });

  const passed = result.status === 0 && !result.error;

  results.checks.push({
    name,
    status: passed ? 'PASS' : 'FAIL',
    exitCode: result.status,
    error: result.error?.message || null,
    stdout: result.stdout || '',
    stderr: result.stderr || ''
  });

  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name}`);
  return passed;
}

const git = spawnSync('git', ['rev-parse', '--short', 'HEAD'], {
  cwd: root,
  encoding: 'utf8'
});

results.commit = git.stdout?.trim() || 'unknown';

const branch = spawnSync('git', ['branch', '--show-current'], {
  cwd: root,
  encoding: 'utf8'
});

results.branch = branch.stdout?.trim() || 'unknown';

check('Git repository', 'git', ['rev-parse', '--is-inside-work-tree']);
check('Node package manifest', 'node', [
  '-e',
  "const p=require('./package.json');if(!p.scripts?.test)process.exit(1)"
]);
check('Dependency availability', 'npm', ['ls', '--depth=0']);
check('Automated test suite', 'npm', ['test']);

const env = fs.existsSync('.env');
const envExample = fs.existsSync('.env.example');

results.checks.push({
  name: 'Environment configuration template',
  status: envExample ? 'PASS' : 'WARN',
  detail: envExample
    ? '.env.example exists'
    : 'Review environment configuration template'
});

results.checks.push({
  name: 'Production environment',
  status: 'NOT VERIFIED',
  detail: 'Requires explicit production environment and deployment target'
});

results.checks.push({
  name: 'Database migrations',
  status: 'NOT VERIFIED',
  detail: 'Requires configured deployment database'
});

results.checks.push({
  name: 'Live endpoint health',
  status: 'NOT VERIFIED',
  detail: 'Requires deployed application URL'
});

results.checks.push({
  name: 'Rollback readiness',
  status: 'NOT VERIFIED',
  detail: 'Requires verified backup and rollback procedure'
});

const passed = results.checks.filter(x => x.status === 'PASS').length;
const failed = results.checks.filter(x => x.status === 'FAIL').length;
const pending = results.checks.filter(
  x => x.status === 'NOT VERIFIED' || x.status === 'WARN'
).length;

results.summary = {
  total: results.checks.length,
  passed,
  failed,
  pending,
  overall: failed ? 'FAILED' : 'INCOMPLETE'
};

fs.writeFileSync(
  path.join(output, 'results.json'),
  JSON.stringify(results, null, 2)
);

const escape = value => String(value).replace(
  /[&<>"']/g,
  c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])
);

const rows = results.checks.map(x => `
<tr>
<td>${escape(x.name)}</td>
<td>${escape(x.status)}</td>
<td>${escape(x.detail || x.error || '')}</td>
</tr>`).join('');

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width">
<title>USEME Deployment Verification</title>
<style>
body{font-family:Arial;margin:30px;background:#f4f5f7;color:#222}
main{max-width:1000px;margin:auto;background:white;padding:25px;border-radius:12px}
table{width:100%;border-collapse:collapse}
td,th{padding:12px;border-bottom:1px solid #ddd;text-align:left}
h1{color:#183153}
</style>
</head>
<body>
<main>
<h1>USEME Release Verification</h1>
<p>Timestamp: ${escape(timestamp)}</p>
<p>Commit: ${escape(results.commit)}</p>
<p>Branch: ${escape(results.branch)}</p>
<h2>${escape(results.summary.overall)}</h2>
<p>Passed: ${passed} | Failed: ${failed} | Pending: ${pending}</p>
<table>
<thead><tr><th>Check</th><th>Status</th><th>Details</th></tr></thead>
<tbody>${rows}</tbody>
</table>
<p>Production deployment has not been authorized by this verification.</p>
</main>
</body>
</html>`;

fs.writeFileSync(path.join(output, 'report.html'), html);

console.log('\n========== USEME RELEASE RESULTS ==========');
console.log(JSON.stringify(results.summary, null, 2));
console.log(`\nJSON: ${output}/results.json`);
console.log(`HTML: ${output}/report.html`);

if (failed) process.exitCode = 1;
