import { createServer, type Server } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig, type AppConfig } from '../config.ts';
import type { BuiltAgentCard } from '../types/agent-card.ts';
import { computeSha256Hex } from './01-build-card.ts';

export interface HostCardResult {
  writtenFilePath: string;
  byteLength: number;
  verifiedSha256Hex: string;
  publicAgentUri: string;
}

/**
 * Step 2A: Persists the Agent Card's exact canonical bytes to disk.
 *
 * CRITICAL (from Concordium docs):
 * "The URL must be publicly reachable and must serve exactly the bytes the tool
 * returned (no reformatting)."
 *
 * TODO (production/demo deployment):
 * Deploy `public/.well-known/agent-card.json` to a public HTTPS host with zero
 * minification/re-serialization (e.g., Cloudflare Pages, GitHub Pages, or Fly.io)
 * and set `AGENT_CARD_PUBLIC_URL` in `.env` to that exact HTTPS URL.
 */
export async function writeAgentCardForHosting(
  built: BuiltAgentCard,
  config: AppConfig,
): Promise<HostCardResult> {
  const absolutePath = resolve(config.cardOutputPath);
  await mkdir(dirname(absolutePath), { recursive: true });

  const rawBytes = Buffer.from(built.canonicalJson, 'utf8');
  await writeFile(absolutePath, rawBytes);

  // Read back exact bytes from disk and confirm hash integrity.
  const persisted = await readFile(absolutePath, 'utf8');
  const verifiedSha256Hex = computeSha256Hex(persisted);
  if (verifiedSha256Hex !== built.metadataHashHex) {
    throw new Error(
      `Card byte integrity mismatch after write: expected ${built.metadataHashHex}, got ${verifiedSha256Hex}`,
    );
  }

  return {
    writtenFilePath: absolutePath,
    byteLength: rawBytes.byteLength,
    verifiedSha256Hex,
    publicAgentUri: config.agent.cardPublicUrl,
  };
}

/**
 * Step 2B: Minimal local HTTP server serving `/.well-known/agent-card.json`
 * byte-for-byte for local development or reverse-proxy tunneling.
 */
export function startLocalAgentCardServer(
  cardFilePath: string,
  port: number,
): Server {
  const absolutePath = resolve(cardFilePath);

  const server = createServer(async (req, res) => {
    const reqPath = (req.url ?? '/').split('?')[0];

    if (req.method === 'GET' && reqPath === '/.well-known/agent-card.json') {
      try {
        const bytes = await readFile(absolutePath);
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': bytes.byteLength,
          'Cache-Control': 'no-transform',
          'Access-Control-Allow-Origin': '*',
        });
        res.end(bytes);
      } catch {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            error: 'agent_card_not_found',
            message: `Run demo:dry-run first to generate ${absolutePath}`,
          }),
        );
      }
      return;
    }

    if (req.method === 'GET' && reqPath === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not_found' }));
  });

  server.listen(port, '127.0.0.1', () => {
    console.log(
      `[host:card] Serving ${absolutePath} at http://127.0.0.1:${port}/.well-known/agent-card.json`,
    );
  });

  return server;
}

// Allow running directly via `npm run host:card`
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const config = loadConfig();
  startLocalAgentCardServer(config.cardOutputPath, config.cardHostPort);
}
