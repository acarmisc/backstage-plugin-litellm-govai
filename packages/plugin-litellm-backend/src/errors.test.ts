import { describe, test } from 'node:test';
import assert from 'node:assert';
import { toHttpError } from './errors';
import { ProvisioningError } from './provisioning';
import { KeyServiceError } from './services/keyService';

describe('toHttpError', () => {
  test('passes client-facing errors through', () => {
    const provisioning = toHttpError(new ProvisioningError('Not found', 'Create the user', false));
    assert.strictEqual(provisioning.status, 404);
    assert.deepStrictEqual(provisioning.body, { error: 'Not found', hint: 'Create the user', provisioning: false });

    const key = toHttpError(new KeyServiceError(400, { error: 'team_id is required' }));
    assert.strictEqual(key.status, 400);
    assert.deepStrictEqual(key.body, { error: 'team_id is required' });
  });

  test('does not expose foreign errors that carry status and body', () => {
    const foreign = Object.assign(new Error('boom'), { status: 400, body: { secret: 'internal' } });
    const { status, body } = toHttpError(foreign);
    assert.strictEqual(status, 500);
    assert.deepStrictEqual(body, { error: 'Internal error' });
  });

  test('sanitizes Backstage error messages', () => {
    const error = Object.assign(new Error('bad token sk-abcdefgh12345678'), { name: 'InputError' });
    assert.deepStrictEqual(toHttpError(error).body, { error: 'bad token sk-[redacted]' });
  });
});
