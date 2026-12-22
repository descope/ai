# Descope MCP Auth Starter

A remote MCP server with one tool, `get_forecast`, protected by OAuth 2.1 with Descope as the authorization server. The server validates each access token's signature, audience, and scopes, and the tool requires the `weather:read` scope.

The same server is in two languages, so you can pick one:

- `typescript/`: Express with [`@descope/mcp-express`](https://github.com/descope/mcp-express). Needs Node.js 20.19 or later, or 22.12 or later on the 22 line.
- `python/`: The official [MCP Python SDK](https://github.com/modelcontextprotocol/python-sdk) with the [Descope Python SDK](https://github.com/descope/python-sdk). Needs Python 3.12 or later.

The [Add MCP Auth to Your Server with Descope](https://docs.descope.com/mcp/add-oauth-to-mcp-server) guide explains each part of the code.

## 1. Register the server in Descope

1. In the Descope Console, turn on CIMD, DCR, or both in [Project Settings > OIDC](https://app.descope.com/settings/project/oidc). Both are off by default. Do this first, so that your new Resource uses your project's issuer, which this starter expects. CIMD also needs your client's domain under **Approved domains**, such as `claude.ai` for Claude and Claude Code.
2. Open [Resources](https://app.descope.com/resources), click **+ Resource**, and choose **MCP Server**.
3. Set the MCP Server URL to `http://localhost:3000/mcp` for TypeScript or `http://localhost:8000/mcp` for Python.
4. Add the scope `weather:read` under **MCP Server Scopes**.

The MCP Server URL must match the URL in your `.env` exactly, including the `/mcp` path and any trailing slash.

A Resource created while CIMD and DCR were both off has its own issuer. If you reuse one, see [Register the Server in Descope](https://docs.descope.com/mcp/add-oauth-to-mcp-server#register-the-server-in-descope).

## 2. Run the server

TypeScript:

```bash
cd typescript
cp .env.example .env   # then replace <PROJECT_ID>
bun install            # or npm install
bun run start          # or npm start
```

Python:

```bash
cd python
cp .env.example .env   # then replace <PROJECT_ID>
uv sync
uv run --env-file .env uvicorn server:app --port 8000
```

## 3. Test it

1. `curl -i -X POST -H "Content-Type: application/json" -d '{}' http://localhost:3000/mcp` returns `401` with a `WWW-Authenticate` header that names the metadata URL. Use port `8000` for Python.
2. `npx @modelcontextprotocol/inspector` connects to the same URL over Streamable HTTP, signs you in through Descope, and can call `get_forecast`.

## 4. Run the automated tests

Each folder has tests that start the server against a local signing key, so they don't need a Descope project. They check that the server answers `401` without a token, serves the protected resource metadata, rejects expired tokens, session tokens, and tokens for another server, and enforces the `weather:read` scope on `get_forecast`.

```bash
cd typescript && bun run test   # or npm test
cd python && uv run pytest
```

## Next steps

To add the server to Claude Code, Cursor, VS Code, or Claude, follow [Connect a Client](https://docs.descope.com/mcp/add-oauth-to-mcp-server#connect-a-client). If something fails, check [Troubleshooting](https://docs.descope.com/mcp/add-oauth-to-mcp-server#troubleshooting).
