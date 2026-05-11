import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import { env } from './env';
import { razorpay } from './oauth/razorpay';
import { paystack } from './oauth/paystack';
import { arciumWebhook } from './webhooks/arcium';
import { sse } from './sse';
import { score } from './routes/score';
import { v1, v1Admin } from './routes/v1';
import { startDeliveryLoop } from './webhooks/dispatcher';

const app = new Hono();

app.use('*', logger());

// Public v1 endpoints are CORS-permissive (any lender frontend can call them
// with a server-issued API key). Internal/merchant endpoints are locked to the
// ProofFlow web app origin.
app.use('/v1/*', cors({ origin: '*', credentials: false }));
app.use(
  '*',
  cors({
    origin: [env.NEXT_PUBLIC_APP_URL, 'http://localhost:3000'],
    credentials: true,
  }),
);

app.get('/', (c) =>
  c.json({
    name: 'proofflow-api',
    status: 'ok',
    docs: 'https://proofflow.dev/integrations',
    public_api: '/v1',
  }),
);
app.get('/healthz', (c) => c.json({ ok: true }));

app.route('/oauth/razorpay', razorpay);
app.route('/oauth/paystack', paystack);
app.route('/webhooks/arcium', arciumWebhook);
app.route('/sse', sse);
app.route('/score', score);

// Public integration surface
app.route('/v1', v1);
app.route('/admin', v1Admin);

// Background webhook delivery loop (no-op until subscriptions exist)
startDeliveryLoop();

const port = env.API_PORT;
console.log(`proofflow-api listening on :${port}`);
serve({ fetch: app.fetch, port });
