// Starts server.ts against a fake Descope key endpoint, so tests need no Descope
// project. Tokens signed with the fake key validate the same way real ones do.
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

const PROJECT_ID = 'Ptestproject';
const KID = 'test-key';
const root = fileURLToPath(new URL('..', import.meta.url));

let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
let keyServer: http.Server;
let issuer: string;
let serverUrl: string;
let server: ChildProcess;

async function freePort(): Promise<number> {
  const s = http.createServer().listen(0);
  await once(s, 'listening');
  const { port } = s.address() as AddressInfo;
  s.close();
  return port;
}

before(async () => {
  const keys = await generateKeyPair('RS256');
  privateKey = keys.privateKey;
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: KID, alg: 'RS256', use: 'sig' };

  // The Descope SDK fetches the project's signing keys from <base URL>/v3/keys/<project ID>.
  keyServer = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url?.endsWith(`/keys/${PROJECT_ID}`)) {
      res.end(JSON.stringify({ keys: [jwk] }));
    } else {
      res.statusCode = 404;
      res.end('{}');
    }
  });
  keyServer.listen(0, '127.0.0.1');
  await once(keyServer, 'listening');
  const keyOrigin = `http://127.0.0.1:${(keyServer.address() as AddressInfo).port}`;
  issuer = `${keyOrigin}/v1/apps/${PROJECT_ID}`;

  const port = await freePort();
  serverUrl = `http://localhost:${port}/mcp`;
  server = spawn(`${root}node_modules/.bin/tsx`, ['server.ts'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      SERVER_URL: serverUrl,
      DESCOPE_MCP_SERVER_WELL_KNOWN_URL: `${issuer}/.well-known/openid-configuration`,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  // Fail fast if the server crashes or never starts. Without this, the hook would hang.
  const [chunk] = await Promise.race([
    once(server.stdout as NodeJS.ReadableStream, 'data'),
    once(server, 'exit').then(([code]) => {
      throw new Error(`server.ts exited before it started (code ${code})`);
    }),
    new Promise<never>((_, reject) => {
      setTimeout(
        () => reject(new Error('server.ts did not start within 20 seconds')),
        20_000,
      ).unref();
    }),
  ]);
  assert.match(String(chunk), /MCP server on/);
});

after(() => {
  server?.kill();
  keyServer?.close();
});

function token({
  aud = serverUrl,
  scope = 'weather:read',
  tokenType = 'access_token' as string | null,
  expiresIn = '10m',
  extra = {},
}: {
  aud?: string;
  scope?: string;
  tokenType?: string | null;
  expiresIn?: string | number;
  extra?: Record<string, unknown>;
} = {}): Promise<string> {
  const claims: Record<string, unknown> = { scope, azp: 'test-client', ...extra };
  if (tokenType) claims.token_type = tokenType;
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: KID })
    .setIssuer(issuer)
    .setSubject('U123')
    .setAudience(aud)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(privateKey);
}

type RpcMessage = { result?: { isError?: boolean; content?: { text: string }[] }; error?: unknown };

async function rpc(body: object, bearer?: string, sessionId?: string) {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
  };
  if (bearer) headers.authorization = `Bearer ${bearer}`;
  if (sessionId) headers['mcp-session-id'] = sessionId;
  const res = await fetch(serverUrl, { method: 'POST', headers, body: JSON.stringify(body) });
  const text = await res.text();
  const data = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => JSON.parse(line.slice(5)) as RpcMessage);
  const message = data[0] ?? (text.startsWith('{') ? (JSON.parse(text) as RpcMessage) : undefined);
  return { res, message };
}

const initialize = (bearer?: string) =>
  rpc(
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'tests', version: '1' },
      },
    },
    bearer,
  );

async function callForecast(bearer: string) {
  const init = await initialize(bearer);
  assert.equal(init.res.status, 200);
  const sessionId = init.res.headers.get('mcp-session-id') ?? undefined;
  await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, bearer, sessionId);
  const { message } = await rpc(
    {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'get_forecast', arguments: { city: 'Paris' } },
    },
    bearer,
    sessionId,
  );
  return message;
}

describe('mcp-oauth-starter (TypeScript)', () => {
  test('a request without a token points to the metadata', async () => {
    const { res } = await initialize();
    assert.equal(res.status, 401);
    assert.match(res.headers.get('www-authenticate') ?? '', /resource_metadata=/);
  });

  test('the metadata names this server and the Descope issuer', async () => {
    const res = await fetch(new URL('/.well-known/oauth-protected-resource/mcp', serverUrl));
    const metadata = (await res.json()) as { resource: string; authorization_servers: string[] };
    assert.equal(metadata.resource, serverUrl);
    assert.deepEqual(metadata.authorization_servers, [issuer]);
  });

  const rejected: [string, () => Promise<string>][] = [
    ['audience is only the project ID', () => token({ aud: PROJECT_ID })],
    ['audience is another server', () => token({ aud: 'https://other.example.com/mcp' })],
    [
      'token is a session token, with no token_type',
      () => token({ tokenType: null, extra: { drn: 'DS' } }),
    ],
    ['token has expired', () => token({ expiresIn: Math.floor(Date.now() / 1000) - 60 })],
    ['token is malformed', async () => 'not.a.jwt'],
  ];
  for (const [name, make] of rejected) {
    test(`rejects a token when the ${name}`, async () => {
      const { res } = await initialize(await make());
      assert.equal(res.status, 401);
    });
  }

  test('accepts an access token issued for this server', async () => {
    const { res } = await initialize(await token());
    assert.equal(res.status, 200);
  });

  test('the tool runs with the weather:read scope', async () => {
    const message = await callForecast(await token({ scope: 'weather:read' }));
    assert.ok(!message?.result?.isError, JSON.stringify(message));
    assert.match(message?.result?.content?.[0]?.text ?? '', /^Forecast for Paris: sunny\./);
  });

  test('the tool fails without the weather:read scope', async () => {
    const message = await callForecast(await token({ scope: 'openid' }));
    const failed = message?.error !== undefined || message?.result?.isError === true;
    assert.ok(failed, JSON.stringify(message));
  });
});
