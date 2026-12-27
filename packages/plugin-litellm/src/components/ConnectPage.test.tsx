import { fakeAlertApi } from '../testing/setupDom';
import { TestTheme } from '../testing/TestTheme';
import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import { render, cleanup, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TestApiProvider } from '@backstage/test-utils';
import { alertApiRef } from '@backstage/core-plugin-api';
import { ConnectPage } from './ConnectPage';
import { liteLlmApiRef, LiteLlmApiInterface } from '../api';

const originalSubmit = HTMLFormElement.prototype.submit;
let submits: HTMLFormElement[] = [];

beforeEach(() => {
  submits = [];
  HTMLFormElement.prototype.submit = function submitStub(this: HTMLFormElement) {
    submits.push(this);
  };
});

afterEach(() => {
  HTMLFormElement.prototype.submit = originalSubmit;
  cleanup();
});

const teams = [
  { team_id: 't1', team_alias: 'Team A', models: [], spend: 0 },
  { team_id: 't2', team_alias: 'Team B', models: [], spend: 0 },
];

const mockApi = (over: Partial<LiteLlmApiInterface> = {}) => {
  const connectLocalClient = async (_uri: string, team?: string) => ({ key: `key-${team}`, team: team ?? null });
  return {
    getTeams: async () => teams,
    connectLocalClient,
    ...over,
  } as unknown as LiteLlmApiInterface;
};

const renderPage = (search: string, api: LiteLlmApiInterface) =>
  render(
    <TestTheme>
      <MemoryRouter initialEntries={[`/litellm/connect${search}`]}>
        <TestApiProvider
          apis={[
            [alertApiRef, fakeAlertApi],
            [liteLlmApiRef, api],
          ]}
        >
          <ConnectPage />
        </TestApiProvider>
      </MemoryRouter>
    </TestTheme>,
  );

describe('ConnectPage', () => {
  test('mints a key per team and hands them back in one form POST', async () => {
    const calls: Array<[string, string | undefined]> = [];
    const api = mockApi({
      connectLocalClient: async (uri: string, team?: string) => {
        calls.push([uri, team]);
        return { key: `key-${team}`, team: team ?? null };
      },
    });
    renderPage('?redirect_uri=http://localhost:51234/callback&state=abc', api);

    fireEvent.click(await screen.findByText('Connect', { selector: 'button' }));

    await waitFor(() => assert.strictEqual(submits.length, 1));
    assert.deepStrictEqual(calls, [
      ['http://localhost:51234/callback', 't1'],
      ['http://localhost:51234/callback', 't2'],
    ]);

    const form = submits[0];
    assert.strictEqual(form, document.querySelector('form'));
    assert.strictEqual(form.getAttribute('action'), 'http://localhost:51234/callback');
    assert.strictEqual(form.method, 'post');
    const fields = [...form.querySelectorAll('input')].map(i => [i.name, i.value]);
    assert.deepStrictEqual(fields, [
      ['state', 'abc'],
      ['key', 'key-t1'],
      ['key', 'key-t2'],
    ]);
  });

  test('shows the invalid-link alert for a redirect_uri that is not loopback', async () => {
    renderPage('?redirect_uri=http://evil.example.com/callback&state=abc', mockApi());
    assert.ok(await screen.findByText(/Invalid connection link/));
    assert.strictEqual(submits.length, 0);
  });
});
