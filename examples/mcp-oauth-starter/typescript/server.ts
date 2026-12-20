import 'dotenv/config';
import { defineTool, descopeMcpAuthRouter } from '@descope/mcp-express';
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

app.use(descopeMcpAuthRouter((server) => getForecast(server)));

app.listen(3000, () => console.log('MCP server on http://localhost:3000/mcp'));
