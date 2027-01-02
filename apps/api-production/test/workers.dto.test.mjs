import test from 'node:test';
import assert from 'node:assert/strict';
import { validate } from 'class-validator';
import { UpdateWorkerProfileDto } from '../dist/workers/workers.dto.js';

test('worker profile accepts the seeded UUIDv5 service catalogue identifiers', async () => {
  const dto = Object.assign(new UpdateWorkerProfileDto(), {
    headline: 'Independent home-services professional',
    bio: 'Regression fixture for deterministic service ids.',
    experienceYears: 3,
    categoryIds: ['f3a7b3fb-e2af-5940-8851-7e0cc32951ef']
  });

  const errors = await validate(dto);
  assert.deepEqual(errors, []);
});

test('worker profile still rejects malformed service identifiers', async () => {
  const dto = Object.assign(new UpdateWorkerProfileDto(), {
    headline: 'Independent home-services professional',
    experienceYears: 3,
    categoryIds: ['not-a-uuid']
  });

  const errors = await validate(dto);
  assert.ok(errors.some((error) => error.property === 'categoryIds'));
});
