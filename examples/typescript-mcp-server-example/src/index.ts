import { descopeMcpAuthRouter, descopeMcpBearerAuth } from '@descope/mcp-express';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import cors from 'cors';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import { createServer } from './create-server.js';

declare global {
  namespace Express {
    interface Request {
      auth?: AuthInfo;
    }
  }
}

dotenv.config();

const app = express();
const port = Number(process.env.PORT || 3000);
const serverUrl = process.env.SERVER_URL || `http://localhost:${port}`;
const descopeMcpServerIssuer = process.env.DESCOPE_MCP_SERVER_ISSUER;

if (!descopeMcpServerIssuer) {
  throw new Error('Missing required environment variable: DESCOPE_MCP_SERVER_ISSUER');
}

app.use(express.json());
app.use(
  cors({
    origin: true,
    methods: '*',
    allowedHeaders: 'Authorization, Origin, Content-Type, Accept, *',
  }),
);

app.get('/.well-known/oauth-protected-resource', (_req: Request, res: Response) => {
  res.json({
    resource: `${serverUrl}/mcp`,
    authorization_servers: [descopeMcpServerIssuer],
  });
});

app.use(descopeMcpAuthRouter());
app.use(['/mcp'], descopeMcpBearerAuth());

app.post('/mcp', async (req: Request, res: Response) => {
  // Stateless: each request gets its own server and transport
  const { server } = createServer();
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  res.on('close', () => {
    transport.close();
    server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    console.error('Error handling MCP request:', error);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: {
          code: -32603,
          message: 'Internal server error',
        },
        id: null,
      });
    }
  }
});

const methodNotAllowed = (_req: Request, res: Response) => {
  res.status(405).json({
    jsonrpc: '2.0',
    error: {
      code: -32000,
      message: 'Method not allowed.',
    },
    id: null,
  });
};

app.get('/mcp', methodNotAllowed);
app.delete('/mcp', methodNotAllowed);

app.listen(port, () => {
  console.log(`MCP server listening on port ${port}`);
});
