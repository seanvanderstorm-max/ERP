import http from 'node:http';
import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { calculate, ContractError, OPERATIONS } from './calculations.mjs';

const metadataURL = new URL('../metadata.json', import.meta.url);
const MAX_BODY = 256 * 1024;
async function readJSON(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) throw new ContractError('Content-Type must be application/json', 'MEDIA_TYPE');
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0, rejected = false;
    request.on('data', chunk => {
      if (rejected) return;
      size += chunk.length;
      if (size > MAX_BODY) {
        rejected = true; chunks.length = 0;
        reject(new ContractError('Request body exceeds 256 KiB', 'RESOURCE_LIMIT'));
      } else chunks.push(chunk);
    });
    request.on('end', () => {
      if (rejected) return;
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new ContractError('Request body must be valid JSON')); }
    });
    request.on('error', reject);
    request.on('aborted', () => reject(new ContractError('Request body was interrupted')));
  });
}
export async function createServer() {
  const metadata = JSON.parse(await fs.readFile(metadataURL, 'utf8'));
  return http.createServer(async (request, response) => {
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    const send = (status, value) => { response.writeHead(status); response.end(JSON.stringify(value)); };
    try {
      const expectedHost = `127.0.0.1:${request.socket.localPort}`;
      if (request.headers.host !== expectedHost) return send(403, { error:'INVALID_HOST', message:`Use http://${expectedHost}` });
      if (request.headers.origin && request.headers.origin !== `http://${expectedHost}`) return send(403, { error:'INVALID_ORIGIN' });
      const url = new URL(request.url, `http://${expectedHost}`);
      if (request.method === 'GET' && url.pathname === '/health') return send(200, { status:'ok', service:'roof-backend-reconstruction', version:'0.1.0', originalSource:false, runtimeParityVerified:false });
      if (request.method === 'GET' && url.pathname === '/v1/capabilities') return send(200, {
        operations: Object.entries(OPERATIONS).map(([name, {run, ...detail}]) => ({ name, ...detail, implemented:true, runtimeParityVerified:false })),
        featureModules:metadata.modules
      });
      if (request.method === 'GET' && url.pathname === '/v1/data-definitions') return send(200, { schemas:metadata.schemas, reports:metadata.reports });
      if (request.method === 'POST' && url.pathname.startsWith('/v1/calculate/')) {
        const operation = url.pathname.slice('/v1/calculate/'.length);
        return send(200, calculate(operation, await readJSON(request)));
      }
      return send(404, {error:'NOT_FOUND'});
    } catch (error) {
      if (error instanceof ContractError) return send(error.code === 'UNIMPLEMENTED_RULE' ? 501 : error.code === 'MEDIA_TYPE' ? 415 : error.code === 'RESOURCE_LIMIT' ? 413 : 422, {error:error.code, message:error.message});
      console.error(error);
      return send(500, {error:'INTERNAL_ERROR'});
    }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.ROOF_BACKEND_PORT ?? 8786);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('ROOF_BACKEND_PORT must be from 1 to 65535');
  const server = await createServer();
  server.listen(port, '127.0.0.1', () => console.log(`Roof backend ready at http://127.0.0.1:${port}; reconstructed rules, runtime parity unverified`));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close());
}
