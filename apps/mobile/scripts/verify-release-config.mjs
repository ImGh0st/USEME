import { spawnSync } from 'node:child_process';
import path from 'node:path';

const cli = path.resolve('node_modules/expo/bin/cli');
const command = [cli, 'config', '--type', 'public', '--json'];

function runProfile(apiBaseUrl) {
  const env = { ...process.env, EAS_BUILD_PROFILE: 'production' };
  if (apiBaseUrl === null) delete env.EXPO_PUBLIC_API_BASE_URL;
  else env.EXPO_PUBLIC_API_BASE_URL = apiBaseUrl;
  return spawnSync(process.execPath, command, {
    cwd: process.cwd(),
    env,
    encoding: 'utf8',
    timeout: 30_000,
    maxBuffer: 2 * 1024 * 1024
  });
}

const missing = runProfile(null);
if (missing.error) throw missing.error;
if (missing.status === 0) {
  throw new Error('A production mobile build unexpectedly accepted a missing API origin.');
}

const placeholder = runProfile('https://api.useme.example');
if (placeholder.error) throw placeholder.error;
if (placeholder.status === 0) {
  throw new Error('A production mobile build unexpectedly accepted a placeholder API origin.');
}

const validOrigin = 'https://api.useme.app';
const valid = runProfile(validOrigin);
if (valid.error) throw valid.error;
if (valid.status !== 0) {
  throw new Error('A valid production API origin was rejected by Expo config.\n' + valid.stderr);
}
let config;
try { config = JSON.parse(valid.stdout); }
catch { throw new Error('Expo config did not emit valid JSON.\n' + valid.stdout); }
if (config.extra?.apiBaseUrl !== validOrigin) {
  throw new Error('Expo release config did not preserve the selected API origin.');
}
process.stdout.write('Production mobile configuration correctly rejects missing/placeholder API origins and accepts a public HTTPS origin.\n');
