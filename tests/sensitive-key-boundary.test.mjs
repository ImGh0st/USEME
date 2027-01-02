import test from 'node:test';
import assert from 'node:assert/strict';
import { createPoolingService } from '../apps/api/src/modules/pooling/service.mjs';
import { createPlatformOperationsService } from '../apps/api/src/modules/platform-operations/service.mjs';
import { createWorkerProtectionService } from '../apps/api/src/modules/worker-protection/service.mjs';
import { createContentRightsService } from '../apps/api/src/modules/content-rights/service.mjs';

const sensitiveServices = [
  ['pooling', createPoolingService],
  ['platform operations', createPlatformOperationsService],
  ['worker protection', createWorkerProtectionService],
  ['content rights', createContentRightsService]
];

for (const [name, createService] of sensitiveServices) {
  test(name + ' rejects a sensitive-data encryption key shorter than 32 UTF-8 bytes', () => {
    assert.throws(
      () => createService(null, { sensitiveDataKey: 'x'.repeat(31) }),
      /at least 32 UTF-8 bytes/
    );
  });
}

for (const [name, createService] of sensitiveServices) {
  test(name + ' rejects published development/example encryption keys', () => {
    assert.throws(
      () => createService(null, { sensitiveDataKey: 'DEVELOPMENT-ONLY-KEY-CHANGE-BEFORE-PRODUCTION' }),
      /non-placeholder SENSITIVE_DATA_KEY/
    );
  });
}
