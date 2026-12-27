import { describe, test } from 'node:test';
import assert from 'node:assert';
import { once } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import type { LoggerService } from '@backstage/backend-plugin-api';
import { errorResponseHandler, sendError, toHttpError } from './errors';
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

const silentLogger = {
  info() {},
  warn() {},
  error() {},
  debug() {},
  child() {
    return silentLogger;
  },
} as unknown as LoggerService;

/** Starts the app on 127.0.0.1 with a random port, makes one GET, and closes it. */
async function get(app: express.Express): Promise<{ status: number; body: string }> {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  try {
    return await new Promise((resolve, reject) => {
      http
        .get({ host: '127.0.0.1', port, path: '/' }, res => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', chunk => {
            body += chunk;
          });
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
        })
        .on('error', reject);
    });
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

describe('sendError + errorResponseHandler', () => {
  test('a client-facing error sent via sendError yields its status and body', async () => {
    const app = express();
    app.get('/', (_req, res) => {
      sendError(res, new KeyServiceError(409, { error: 'Key exists' }), silentLogger, 'create key');
    });
    app.use(errorResponseHandler);

    const { status, body } = await get(app);
    assert.strictEqual(status, 409);
    assert.deepStrictEqual(JSON.parse(body), { error: 'Key exists' });
  });

  test('a plain Error sent via sendError yields 500 without its message', async () => {
    const app = express();
    app.get('/', (_req, res) => {
      sendError(res, new Error('db password is hunter2'), silentLogger, 'load keys');
    });
    app.use(errorResponseHandler);

    const { status, body } = await get(app);
    assert.strictEqual(status, 500);
    assert.deepStrictEqual(JSON.parse(body), { error: 'Internal error' });
    assert.ok(!body.includes('hunter2'));
  });

  test('an error passed to next() without sendError skips errorResponseHandler', async () => {
    const app = express();
    app.get('/', (_req, _res, next) => {
      next(new KeyServiceError(400, { error: 'not handled here' }));
    });
    app.use(errorResponseHandler);
    app.use((_err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      res.status(599).send('reached later handler');
    });

    const { status, body } = await get(app);
    assert.strictEqual(status, 599);
    assert.strictEqual(body, 'reached later handler');
  });
});
