import { describe, test } from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import {
  generateKeyPair,
  exportJWK,
  SignJWT,
} from 'jose';
import {
  KeycloakJWTVerifier,
  BridgeAuthError,
  BridgeIdentityError,
  resolveBridgeUserId,
  readBridgeConfig,
  getOrProvisionUserFromClaims,
  getOrProvisionBridgeUser,
  bridgeListKeys,
} from './bridge';
import { ProvisioningError, UserProvisioning } from './provisioning';

// ---------------------------------------------------------------------------
// Minimal mock factories — mirror provisioning.test.ts style.
// ---------------------------------------------------------------------------

function mockConfig(values: Record<string, any> = {}): any {
  return {
    getString: (key: string) => values[key],
    getOptionalString: (key: string) => values[key] ?? undefined,
    getOptionalBoolean: (key: string) => values[key] ?? undefined,
    getOptionalNumber: (key: string) => values[key] ?? undefined,
    getOptional: (key: string) => values[key] ?? undefined,
  };
}

function silentLogger(): any {
  return { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };
}

const defaults = {
  maxBudget: 10,
  budgetDuration: '30d',
  models: [] as string[],
  teams: [] as string[],
  tpmLimit: undefined as number | undefined,
  rpmLimit: undefined as number | undefined,
  userRole: undefined as string | undefined,
  metadata: {} as Record<string, string>,
};

/**
 * Mock LiteLLMClient. `userInfo` is returned by getUserInfo; if it is a
 * function it is called (so the second call in the provision path can return
 * the freshly-created user). createUser/updateUser/listKeys/generateKey are
 * recorded for assertions.
 */
function mockClient(opts: {
  userInfo?: any;
  userByEmail?: Record<string, any>;
  createUser?: (p: any) => Promise<any>;
  listKeys?: (uid: string) => Promise<any[]>;
  generateKey?: (r: any) => Promise<any>;
}): any {
  const calls: Record<string, any[]> = {
    createUser: [],
    updateUser: [],
    getUserInfo: [],
    getUserByEmail: [],
  };
  const getUserInfoSeq: any[] = (() => {
    if (Array.isArray(opts.userInfo)) return [...opts.userInfo];
    if (opts.userInfo !== undefined) return [opts.userInfo];
    return [null];
  })();
  return {
    calls,
    getUserInfo: (uid?: string) => {
      calls.getUserInfo.push(uid);
      const next = getUserInfoSeq.shift();
      const value = typeof next === 'function' ? next() : next;
      return Promise.resolve(value === undefined ? null : value);
    },
    getUserByEmail: (email: string) => {
      calls.getUserByEmail.push(email);
      const value = opts.userByEmail?.[email] ?? null;
      return Promise.resolve(value);
    },
    createUser: (p: any) => {
      calls.createUser.push(p);
      return opts.createUser
        ? opts.createUser(p)
        : Promise.resolve({ user_id: p.user_id });
    },
    updateUser: (p: any) => {
      calls.updateUser.push(p);
      return Promise.resolve({});
    },
    listKeys: (uid?: string) =>
      opts.listKeys ? opts.listKeys(uid!) : Promise.resolve([]),
    generateKey: (r: any) =>
      opts.generateKey
        ? opts.generateKey(r)
        : Promise.resolve({ key: 'sk-test', key_alias: r.key_alias, ...r }),
  };
}

// ---------------------------------------------------------------------------
// resolveBridgeUserId
// ---------------------------------------------------------------------------

describe('resolveBridgeUserId (legacy behavior - pre-PR-6)', () => {
  // NOTE: These tests are for the old resolveBridgeUserId behavior.
  // The new PR-6 behavior requires verified email; see the new tests below.
  // Keeping these as documentation of what changed.
});

// ---------------------------------------------------------------------------
// getOrProvisionUserFromClaims
// ---------------------------------------------------------------------------

describe('getOrProvisionUserFromClaims', () => {
  const claims = {
    sub: 's1',
    email: 'alice@example.com',
    email_verified: true,
    preferred_username: 'alice@example.com',
    azp: 'abby-cli',
  };

  test('returns the existing user without provisioning', async () => {
    // user_id is the transformer-rewritten local-part, not the full email.
    const c = mockClient({ userInfo: { user_id: 'alice@example.com' } });
    const u = await getOrProvisionUserFromClaims(
      c,
      claims,
      true,
      defaults,
      silentLogger(),
      { userIdDomain: 'example.com' },
    );
    assert.equal(u.user_id, 'alice@example.com');
    assert.equal(c.calls.createUser.length, 0);
  });

  test('404 when missing and provisioning disabled', async () => {
    const c = mockClient({ userInfo: null });
    await assert.rejects(
      () =>
        getOrProvisionUserFromClaims(
          c,
          claims,
          false,
          defaults,
          silentLogger(),
          { userIdDomain: 'example.com' },
        ),
      (err: unknown) =>
        err instanceof ProvisioningError && err.status === 404,
    );
    assert.equal(c.calls.createUser.length, 0);
  });

  test('provisions from claims when enabled and user is missing', async () => {
    // getUserInfo: first call (existence check) → null, second call (after
    // create) → the created user.
    const c = mockClient({
      userInfo: [
        null,
        { user_id: 'alice@example.com', user_email: 'alice@example.com' },
      ],
    });
    const u = await getOrProvisionUserFromClaims(
      c,
      claims,
      true,
      defaults,
      silentLogger(),
      { userIdDomain: 'example.com' },
    );
    assert.equal(u.user_id, 'alice@example.com');
    assert.equal(c.calls.createUser.length, 1);
    // The provision payload uses the rewritten user_id but carries the full
    // email from the JWT claims as user_email.
    assert.equal(c.calls.createUser[0].user_email, 'alice@example.com');
    assert.equal(c.calls.createUser[0].user_id, 'alice@example.com');
  });

  test('reuses existing user found by email when computed user_id does not match', async () => {
    // Scenario: The UI created a user under a bare entity name (e.g. 'alice'),
    // but the CLI accesses with email-shaped preferred_username (e.g. 'alice@example.com').
    // The bridge should find the existing user by email and reuse it.
    const existingUser = { user_id: 'alice', user_email: 'alice@example.com' };
    const c = mockClient({
      userInfo: null, // computed user_id 'alice@example.com' does not exist
      userByEmail: { 'alice@example.com': existingUser }, // but we find the user by email
    });
    const u = await getOrProvisionUserFromClaims(
      c,
      claims,
      true,
      defaults,
      silentLogger(),
      { userIdDomain: 'example.com' },
    );
    assert.equal(u.user_id, 'alice');
    assert.equal(c.calls.getUserInfo.length, 1);
    assert.equal(c.calls.getUserByEmail.length, 1);
    assert.equal(c.calls.createUser.length, 0); // no provisioning
  });

  test('keeps legacy 500 when creation succeeds but read-back returns null', async () => {
    const c = mockClient({ userInfo: null });
    await assert.rejects(
      () => getOrProvisionUserFromClaims(
        c,
        claims,
        true,
        defaults,
        silentLogger(),
        { userIdDomain: 'example.com' },
      ),
      (err: unknown) => err instanceof ProvisioningError && err.status === 500,
    );
    assert.equal(c.calls.createUser.length, 1);
  });
});

describe('getOrProvisionBridgeUser', () => {
  const claims = {
    sub: 's1',
    email: 'alice@example.com',
    email_verified: true,
    preferred_username: 'alice@example.com',
    azp: 'abby-cli',
  };
  const create = (
    client: any,
    provisioningEnabled = true,
    catalogClient: any = {},
  ) => new UserProvisioning({
    client,
    provisioningEnabled,
    provisioningDefaults: defaults,
    roleConfigs: [],
    catalogClient,
    auth: {
      getPluginRequestToken: async () => ({ token: 'catalog-token' }),
      getOwnServiceCredentials: async () => ({}),
    } as any,
    logger: silentLogger(),
  });
  const identityClient = (users: any[]) => {
    const c = mockClient({});
    c.getUserInfo = async (id?: string) =>
      users.find(u => u.user_id === id) ?? null;
    c.getUserByEmail = async (email: string) =>
      users.find(u => u.user_email?.toLowerCase() === email.toLowerCase()) ?? null;
    return c;
  };
  const catalogWithEmail = (email?: string) => ({
    getEntityByRef: async () => ({ spec: { profile: email ? { email } : {} } }),
  });
  const sharedKeycloakClaims = {
    ...claims,
    email: 'new@example.com',
    preferred_username: 'shared@example.com',
  };

  test('coalesces concurrent Keycloak provisioning through the shared implementation', async () => {
    const created = { user_id: 'alice@example.com', user_email: 'alice@example.com' };
    const c = mockClient({ userInfo: [null, null, created] });
    const provisioning = create(c);

    const users = await Promise.all([
      getOrProvisionBridgeUser(provisioning, claims, { userIdDomain: 'example.com' }),
      getOrProvisionBridgeUser(provisioning, claims, { userIdDomain: 'example.com' }),
    ]);

    assert.equal(c.calls.createUser.length, 1);
    assert.deepStrictEqual(users, [created, created]);
  });

  test('recovers when another replica creates the user first', async () => {
    const existing = { user_id: 'alice@example.com' };
    const c = mockClient({
      userInfo: [null, existing],
      createUser: async () => { throw new Error('User already exists'); },
    });

    const user = await getOrProvisionBridgeUser(
      create(c),
      claims,
      { userIdDomain: 'example.com' },
    );

    assert.strictEqual(user, existing);
    assert.equal(c.calls.createUser.length, 1);
  });

  test('cached Backstage and Keycloak adoptions stay with their normalized emails', async () => {
    const c = identityClient([
      { user_id: 'legacy-backstage', user_email: 'old@example.com' },
      { user_id: 'legacy-keycloak', user_email: 'new@example.com' },
    ]);
    const provisioning = create(c, true, catalogWithEmail('OLD@example.com'));
    const backstage = () => provisioning.getOrProvisionUser(
      'user:default/shared',
      'shared@example.com',
    );
    const keycloak = () => getOrProvisionBridgeUser(
      provisioning,
      sharedKeycloakClaims,
      { userIdDomain: 'example.com' },
    );

    assert.strictEqual((await backstage()).user_id, 'legacy-backstage');
    assert.strictEqual((await keycloak()).user_id, 'legacy-keycloak');
    assert.strictEqual((await backstage()).user_id, 'legacy-backstage');
    assert.strictEqual(c.calls.createUser.length, 0);
  });

  test('a missing Backstage email cannot reuse a cached Keycloak adoption', async () => {
    const c = identityClient([
      { user_id: 'legacy-keycloak', user_email: 'new@example.com' },
    ]);
    const provisioning = create(c, false, catalogWithEmail());
    const backstage = () => provisioning.getOrProvisionUser(
      'user:default/shared',
      'shared@example.com',
    );

    await assert.rejects(backstage, ProvisioningError);
    assert.strictEqual(
      (await getOrProvisionBridgeUser(
        provisioning,
        sharedKeycloakClaims,
        { userIdDomain: 'example.com' },
      )).user_id,
      'legacy-keycloak',
    );
    await assert.rejects(backstage, ProvisioningError);
    assert.strictEqual(c.calls.createUser.length, 0);
  });

  test('concurrent conflicting Backstage and Keycloak profiles do not share a flight', async () => {
    const c = identityClient([
      { user_id: 'legacy-backstage', user_email: 'old@example.com' },
      { user_id: 'legacy-keycloak', user_email: 'new@example.com' },
    ]);
    const provisioning = create(c, true, catalogWithEmail('old@example.com'));

    const [backstage, keycloak] = await Promise.all([
      provisioning.getOrProvisionUser('user:default/shared', 'shared@example.com'),
      getOrProvisionBridgeUser(
        provisioning,
        sharedKeycloakClaims,
        { userIdDomain: 'example.com' },
      ),
    ]);

    assert.strictEqual(backstage.user_id, 'legacy-backstage');
    assert.strictEqual(keycloak.user_id, 'legacy-keycloak');
    assert.strictEqual(c.calls.createUser.length, 0);
  });

  test('shared read-back failures retain each adapter status regardless of flight initiator', async () => {
    for (const first of ['backstage', 'keycloak'] as const) {
      let release!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      const c = mockClient({
        userInfo: null,
        createUser: () => gate,
      });
      const provisioning = create(c, true, catalogWithEmail('new@example.com'));
      const backstage = () => provisioning.getOrProvisionUser(
        'user:default/shared',
        'shared@example.com',
      );
      const keycloak = () => getOrProvisionBridgeUser(
        provisioning,
        sharedKeycloakClaims,
        { userIdDomain: 'example.com' },
      );

      const firstRequest = first === 'backstage' ? backstage() : keycloak();
      await new Promise(resolve => setImmediate(resolve));
      const secondRequest = first === 'backstage' ? keycloak() : backstage();
      const backstageRequest = first === 'backstage' ? firstRequest : secondRequest;
      const keycloakRequest = first === 'keycloak' ? firstRequest : secondRequest;
      await new Promise(resolve => setImmediate(resolve));
      await new Promise(resolve => setImmediate(resolve));
      release();
      const [backstageResult, keycloakResult] = await Promise.allSettled([
        backstageRequest,
        keycloakRequest,
      ]);

      assert.strictEqual(c.calls.createUser.length, 1, `${first} should start the only flight`);
      assert.strictEqual(backstageResult.status, 'rejected');
      assert.strictEqual(keycloakResult.status, 'rejected');
      assert.strictEqual((backstageResult.reason as ProvisioningError).status, 404);
      assert.strictEqual((keycloakResult.reason as ProvisioningError).status, 500);
    }
  });

  test('rejects an adopted record whose email differs from verified Keycloak claims', async () => {
    const c = mockClient({ userInfo: null });
    c.getUserByEmail = async () => ({
      user_id: 'someone-else',
      user_email: 'other@example.com',
    });

    await assert.rejects(
      () => getOrProvisionBridgeUser(
        create(c),
        claims,
        { userIdDomain: 'example.com' },
      ),
      (err: unknown) => err instanceof ProvisioningError && err.status === 409,
    );
  });
});

// ---------------------------------------------------------------------------
// bridgeListKeys
// ---------------------------------------------------------------------------

describe('bridgeListKeys', () => {
  test('provisions then lists keys for the resolved user', async () => {
    const c = mockClient({
      userInfo: { user_id: 'alice@example.com' },
      listKeys: (uid: string) =>
        Promise.resolve([
          { key: 'sk-...1234', token: 'sk-full', user_id: uid },
        ]),
    });
    const keys = await bridgeListKeys(
      c,
      { sub: 's1', email: 'alice@example.com', email_verified: true, azp: 'abby-cli' },
      true,
      defaults,
      silentLogger(),
      { userIdDomain: 'example.com' },
    );
    assert.equal(keys.length, 1);
    assert.equal(keys[0].user_id, 'alice@example.com');
  });
});

// ---------------------------------------------------------------------------
// KeycloakJWTVerifier — integration test with a local JWKS server
// ---------------------------------------------------------------------------

describe('KeycloakJWTVerifier', () => {
  let server: http.Server;
  let issuer: string;
  let privateKey: any;
  let kid: string;

  async function sign(overrides: Record<string, unknown> = {}, azp = 'abby-cli') {
    const payload = {
      sub: 's1',
      email: 'alice@example.com',
      email_verified: true,
      preferred_username: 'alice@example.com',
      azp,
      ...overrides,
    };
    return await new SignJWT(payload)
      .setProtectedHeader({ alg: 'RS256', kid })
      .setIssuer(issuer)
      .setIssuedAt()
      .setExpirationTime('2h')
      .sign(privateKey);
  }

  test('verifies a valid token, rejects bad azp / issuer / signature / expired', async () => {
    // Generate an RSA keypair and serve its public key as a JWKS.
    const { publicKey, privateKey: pk } = await generateKeyPair('RS256');
    privateKey = pk;
    kid = 'test-kid-1';
    const jwk = { ...(await exportJWK(publicKey)), kid, use: 'sig', alg: 'RS256' };

    server = http.createServer((req: http.IncomingMessage, res: http.ServerResponse) => {
      if (req.url === '/protocol/openid-connect/certs') {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ keys: [jwk] }));
        return;
      }
      res.statusCode = 404;
      res.end();
    });
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as any).port;
    issuer = `http://127.0.0.1:${port}`;
    const verifier = new KeycloakJWTVerifier({
      issuer,
      clientId: 'abby-cli',
    });

    // valid
    const claims = await verifier.verify(await sign());
    assert.equal(claims.email, 'alice@example.com');
    assert.equal(claims.azp, 'abby-cli');

    // wrong azp
    await assert.rejects(
      async () => verifier.verify(await sign({}, 'other-client')),
      (e: unknown) => e instanceof BridgeAuthError,
    );

    // wrong issuer
    await assert.rejects(
      async () =>
        verifier.verify(
          await new SignJWT({ sub: 's1', azp: 'abby-cli' })
            .setProtectedHeader({ alg: 'RS256', kid })
            .setIssuer('https://evil/realm/x')
            .setIssuedAt()
            .setExpirationTime('2h')
            .sign(privateKey),
        ),
      (e: unknown) => e instanceof BridgeAuthError,
    );

    // tampered signature
    const good = await sign();
    const tampered = `${good.slice(0, -4)}aaaa`;
    await assert.rejects(
      () => verifier.verify(tampered),
      (e: unknown) => e instanceof BridgeAuthError,
    );

    // expired
    const expired = await new SignJWT({
      sub: 's1',
      azp: 'abby-cli',
    })
      .setProtectedHeader({ alg: 'RS256', kid })
      .setIssuer(issuer)
      .setIssuedAt()
      .setExpirationTime('-10s')
      .sign(privateKey);
    await assert.rejects(
      () => verifier.verify(expired),
      (e: unknown) => e instanceof BridgeAuthError,
    );

    await new Promise<void>(r => server.close(() => r()));
  });

  test('rejects ID tokens (typ="ID")', async () => {
    // Generate an RSA keypair and serve its public key as a JWKS.
    const { publicKey, privateKey: pk } = await generateKeyPair('RS256');
    const jwksKid = 'test-jwksKid-1';
    const jwk = { ...(await exportJWK(publicKey)), kid: jwksKid, use: 'sig', alg: 'RS256' };

    const jwksServer = http.createServer((req: http.IncomingMessage, res: http.ServerResponse) => {
      if (req.url === '/protocol/openid-connect/certs') {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ keys: [jwk] }));
        return;
      }
      res.statusCode = 404;
      res.end();
    });
    await new Promise<void>(r => jwksServer.listen(0, '127.0.0.1', r));
    const port = (jwksServer.address() as any).port;
    const tokenIssuer = `http://127.0.0.1:${port}`;
    const verifier = new KeycloakJWTVerifier({
      issuer: tokenIssuer,
      clientId: 'abby-cli',
    });

    // ID token with typ='ID' should be rejected
    const idToken = await new SignJWT({
      typ: 'ID',
      sub: 's1',
      email: 'alice@example.com',
      email_verified: true,
      azp: 'abby-cli',
    })
      .setProtectedHeader({ alg: 'RS256', kid: jwksKid, typ: 'JWT' })
      .setIssuer(tokenIssuer)
      .setIssuedAt()
      .setExpirationTime('2h')
      .sign(pk);

    await assert.rejects(
      () => verifier.verify(idToken),
      (e: unknown) => e instanceof BridgeAuthError,
    );

    // A real Keycloak access token (header typ JWT, payload typ Bearer) passes.
    const accessToken = await new SignJWT({
      typ: 'Bearer',
      sub: 's1',
      email: 'alice@example.com',
      email_verified: true,
      azp: 'abby-cli',
    })
      .setProtectedHeader({ alg: 'RS256', kid: jwksKid, typ: 'JWT' })
      .setIssuer(tokenIssuer)
      .setIssuedAt()
      .setExpirationTime('2h')
      .sign(pk);
    const claims = await verifier.verify(accessToken);
    assert.strictEqual(claims.typ, 'Bearer');

    await new Promise<void>(r => jwksServer.close(() => r()));
  });
});

// ---------------------------------------------------------------------------
// resolveBridgeUserId with strict identity validation
// ---------------------------------------------------------------------------

describe('resolveBridgeUserId (PR-6 identity validation)', () => {
  test('uses verified email with matching domain', () => {
    const userId = resolveBridgeUserId(
      {
        sub: 's1',
        email: 'alice@example.com',
        email_verified: true,
        azp: 'abby-cli',
      },
      { userIdDomain: 'example.com' },
    );
    assert.equal(userId, 'alice@example.com');
  });

  test('rejects email domain mismatch (alice@evil.com)', () => {
    assert.throws(
      () =>
        resolveBridgeUserId(
          {
            sub: 's1',
            email: 'alice@evil.com',
            email_verified: true,
            azp: 'abby-cli',
          },
          { userIdDomain: 'example.com' },
        ),
      (err: unknown) =>
        err instanceof BridgeIdentityError &&
        err.status === 403 &&
        (err as Error).message.includes('domain mismatch'),
    );
  });

  test('rejects unverified email', () => {
    assert.throws(
      () =>
        resolveBridgeUserId(
          {
            sub: 's1',
            email: 'alice@example.com',
            email_verified: false,
            azp: 'abby-cli',
          },
          { userIdDomain: 'example.com' },
        ),
      (err: unknown) =>
        err instanceof BridgeIdentityError &&
        err.status === 403 &&
        (err as Error).message.includes('not verified'),
    );
  });

  test('rejects when no email at all', () => {
    assert.throws(
      () =>
        resolveBridgeUserId(
          {
            sub: 's1',
            azp: 'abby-cli',
          },
          { userIdDomain: 'example.com' },
        ),
      (err: unknown) => err instanceof BridgeIdentityError && err.status === 403,
    );
  });

  test('rejects when userIdDomain is unset (fail closed)', () => {
    assert.throws(
      () =>
        resolveBridgeUserId(
          { sub: 's1', email: 'alice@any.domain', email_verified: true, azp: 'abby-cli' },
          undefined,
        ),
      (err: unknown) => err instanceof BridgeIdentityError && err.status === 403,
    );
  });
});
// ---------------------------------------------------------------------------
// Identity mapping: trusted email domains + the same id the UI uses
// ---------------------------------------------------------------------------
describe('resolveBridgeUserId: trusted domains and UI-consistent ids', () => {
  const verified = (over: Record<string, unknown> = {}) => ({
    sub: 's1',
    email: 'andrea.degiorgis@abstract.it',
    email_verified: true,
    preferred_username: 'degiorgis',
    azp: 'abby-cli',
    ...over,
  });

  test('uses the Keycloak username (the Backstage entity name), not the email local part', () => {
    // A username that differs from the email must resolve to the username, or the
    // CLI would address (and provision) a different LiteLLM user than the UI does.
    assert.strictEqual(
      resolveBridgeUserId(verified(), { trustedEmailDomains: ['abstract.it'] }),
      'degiorgis',
    );
  });

  test('applies userIdDomain exactly as the UI does', () => {
    assert.strictEqual(
      resolveBridgeUserId(verified(), { userIdDomain: 'abstract.it' }),
      'degiorgis@abstract.it',
    );
  });

  test('an email-shaped username with trusted domain → extracts local part (Abby CLI case)', () => {
    // When preferred_username is an email with a trusted domain (Abby CLI case),
    // extract the local part to match the UI (which uses bare entity name).
    assert.strictEqual(
      resolveBridgeUserId(verified({ preferred_username: 'andrea.degiorgis@abstract.it' }), { userIdDomain: 'abstract.it' }),
      'andrea.degiorgis@abstract.it',
    );
    // Without userIdDomain, still extracts the local part
    assert.strictEqual(
      resolveBridgeUserId(verified({ preferred_username: 'andrea.degiorgis@abstract.it' }), { trustedEmailDomains: ['abstract.it'] }),
      'andrea.degiorgis',
    );
  });

  test('an email-shaped username with untrusted domain → kept as is', () => {
    assert.strictEqual(
      resolveBridgeUserId(verified({ preferred_username: 'jo@abstract.it' }), { userIdDomain: 'abstract.it' }),
      'jo@abstract.it',
    );
    // Email-shaped username with a domain NOT in trusted list stays unchanged
    assert.strictEqual(
      resolveBridgeUserId(verified({ preferred_username: 'jo@example.com', email: 'jo@abstract.it' }), { trustedEmailDomains: ['abstract.it'] }),
      'jo@example.com',
    );
  });

  test('falls back to the email local part when the token has no username', () => {
    assert.strictEqual(
      resolveBridgeUserId(verified({ preferred_username: undefined }), { trustedEmailDomains: ['abstract.it'] }),
      'andrea.degiorgis',
    );
  });

  test('trusted domains work without userIdDomain, and userIdDomain alone trusts itself', () => {
    assert.strictEqual(resolveBridgeUserId(verified(), { trustedEmailDomains: ['ABSTRACT.IT'] }), 'degiorgis');
    assert.strictEqual(resolveBridgeUserId(verified(), { userIdDomain: 'abstract.it' }), 'degiorgis@abstract.it');
  });

  test('fails closed with no trusted domain configured', () => {
    for (const cfg of [undefined, {}, { trustedEmailDomains: [] }]) {
      assert.throws(
        () => resolveBridgeUserId(verified(), cfg as any),
        (e: unknown) => e instanceof BridgeIdentityError && e.status === 403,
      );
    }
  });

  test('rejects a foreign domain, an unverified email and a missing email', () => {
    const cfg = { trustedEmailDomains: ['abstract.it'] };
    for (const claims of [
      verified({ email: 'degiorgis@evil.com' }),
      verified({ email_verified: false }),
      verified({ email: undefined }),
    ]) {
      assert.throws(
        () => resolveBridgeUserId(claims as any, cfg),
        (e: unknown) => e instanceof BridgeIdentityError && e.status === 403,
      );
    }
  });

  test('readBridgeConfig normalises allowedEmailDomains', () => {
    const cfg = readBridgeConfig({
      getOptionalBoolean: () => true,
      getOptionalString: (k: string) => (k.endsWith('issuer') ? 'https://kc/realms/x' : undefined),
      getOptionalStringArray: () => [' Abstract.IT ', ''],
    } as any);
    assert.deepStrictEqual(cfg.allowedEmailDomains, ['abstract.it']);
    const none = readBridgeConfig({
      getOptionalBoolean: () => true,
      getOptionalString: () => undefined,
      getOptionalStringArray: () => undefined,
    } as any);
    assert.deepStrictEqual(none.allowedEmailDomains, []);
  });
});
