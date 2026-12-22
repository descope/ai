import 'dotenv/config';
import { DescopeMcpProvider, defineTool, descopeMcpAuthRouter } from '@descope/mcp-express';
import express from 'express';
import { z } from 'zod';

const app = express();
app.use(express.json());

const getForecast = defineTool({
  name: 'get_forecast',
  description: 'Get the weather forecast for a city',
  input: { city: z.string().describe('City name') },
  scopes: ['weather:read'],
  handler: async ({ city }, extra) => ({
    content: [
      {
        type: 'text',
        text: `Forecast for ${city}: sunny. Requested by ${extra.authInfo.clientId}.`,
      },
    ],
  }),
});

// Accept only tokens issued for this server.
const provider = new DescopeMcpProvider({
  verifyTokenOptions: { audience: process.env.SERVER_URL },
});

app.use(descopeMcpAuthRouter((server) => getForecast(server), provider));

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => console.log(`MCP server on http://localhost:${port}/mcp`));
