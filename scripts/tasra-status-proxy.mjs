/* global AbortSignal, console, fetch, process */
import http from 'node:http';
import { URL } from 'node:url';

// Publish only this public, signed list through ngrok. Chat and credential
// issuance stay on the local gateway, outside the tunnel.
const route = '/api/v1/tasra/status/document-reader';
const upstream = new URL(route, process.env.TASRA_GATEWAY_ORIGIN ?? 'http://127.0.0.1:4400');
const port = Number(process.env.TASRA_STATUS_PROXY_PORT ?? 4403);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('TASRA_STATUS_PROXY_PORT must be an integer between 1 and 65535');
}

const server = http.createServer(async (request, response) => {
  if (request.method !== 'GET' || request.url !== route) {
    response.writeHead(404, { 'Content-Type': 'text/plain' });
    response.end('Not found');
    return;
  }

  try {
    const result = await fetch(upstream, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!result.ok || !result.headers.get('content-type')?.startsWith('application/jwt')) {
      throw new Error('Status list unavailable');
    }
    const token = await result.text();
    response.writeHead(200, { 'Content-Type': 'application/jwt', 'Cache-Control': 'no-store' });
    response.end(token);
  } catch {
    response.writeHead(502, { 'Content-Type': 'text/plain' });
    response.end('Status list unavailable');
  }
});

server.requestTimeout = 10000;
server.listen(port, '127.0.0.1', () => {
  console.log(`Tasra status list: http://127.0.0.1:${port}${route}`);
});
