import type { ConcordiumNetwork } from '../config.ts';
import type { CheckBadgeResult, VerifyAgentCardResult } from '../types/cis8004.ts';

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id: number;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse<T = unknown> {
  jsonrpc: '2.0';
  id: number;
  result?: T;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface McpToolCallResult {
  content?: Array<{ type: string; text?: string; [key: string]: unknown }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

/**
 * Minimal client for the Concordium Hosted Agent Registry MCP service
 * and its public REST twin endpoints.
 *
 * Official docs:
 * https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/mcp-service.html
 * OpenAPI 3:
 * https://agent-registry-mcp.concordium.com/openapi.json
 */
export class ConcordiumRegistryMcpClient {
  private readonly mcpUrl: string;
  private readonly restBaseUrl: string;
  private requestId = 1;

  constructor(mcpUrl: string, restBaseUrl: string) {
    this.mcpUrl = mcpUrl;
    this.restBaseUrl = restBaseUrl.replace(/\/+$/, '');
  }

  async healthz(): Promise<{ ok: boolean; version: string }> {
    const res = await fetch(`${this.restBaseUrl}/healthz`);
    if (!res.ok) {
      throw new Error(`MCP healthz failed with HTTP ${res.status}`);
    }
    return (await res.json()) as { ok: boolean; version: string };
  }

  /**
   * Executes a raw JSON-RPC 2.0 request against POST /mcp.
   * TODO: Verify whether session headers or SSE parsing are required if calling
   * stateful MCP proxies; Concordium's hosted endpoint is documented as stateless JSON-RPC 2.0.
   */
  async rpc<T = unknown>(
    method: string,
    params?: Record<string, unknown>,
    timeoutMs = 15_000,
  ): Promise<T> {
    const payload: JsonRpcRequest = {
      jsonrpc: '2.0',
      id: this.requestId++,
      method,
      ...(params ? { params } : {}),
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(this.mcpUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!res.ok) {
        const bodyText = await res.text();
        throw new Error(`MCP RPC ${method} HTTP ${res.status}: ${bodyText}`);
      }

      const data = (await res.json()) as JsonRpcResponse<T>;
      if (data.error) {
        throw new Error(
          `MCP RPC ${method} error (${data.error.code}): ${data.error.message}`,
        );
      }
      if (data.result === undefined) {
        throw new Error(`MCP RPC ${method} returned empty result`);
      }
      return data.result;
    } finally {
      clearTimeout(timer);
    }
  }

  async initialize(): Promise<unknown> {
    return this.rpc('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'concordium-trusted-agent-demo', version: '0.1.0' },
    });
  }

  async listTools(): Promise<unknown> {
    return this.rpc('tools/list', {});
  }

  /**
   * Calls an MCP tool via `tools/call`.
   * TODO: Once `tools/list` schema is verified against the hosted or local Docker MCP,
   * add strict argument validators per tool name.
   */
  async callTool(
    name: string,
    args: Record<string, unknown>,
  ): Promise<McpToolCallResult> {
    return this.rpc<McpToolCallResult>('tools/call', {
      name,
      arguments: args,
    });
  }

  /**
   * REST twin of `verify_agent_card`:
   * GET /v1/verify-agent-card/{token_address}?network=...&fetch=true|false
   */
  async verifyAgentCardRest(
    tokenAddress: string,
    options?: { network?: ConcordiumNetwork; fetch?: boolean },
  ): Promise<VerifyAgentCardResult> {
    const query = new URLSearchParams();
    if (options?.network) query.set('network', options.network);
    if (options?.fetch !== undefined) query.set('fetch', String(options.fetch));
    const qs = query.toString() ? `?${query.toString()}` : '';

    const url = `${this.restBaseUrl}/v1/verify-agent-card/${encodeURIComponent(tokenAddress)}${qs}`;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`GET ${url} failed with HTTP ${res.status}`);
    }
    const raw = (await res.json()) as Record<string, unknown>;
    return {
      network: String(raw.network ?? options?.network ?? 'unknown'),
      tokenId: String(raw.token_id ?? ''),
      onChainUri: (raw.on_chain_uri as string | null) ?? null,
      onChainHashHex: (raw.on_chain_hash_hex as string | null) ?? null,
      fetchedHashHex: (raw.fetched_hash_hex as string | null) ?? undefined,
      match: (raw.match as boolean | null) ?? null,
      raw,
    };
  }

  /**
   * REST twin of `check_badge`:
   * GET /v1/check-badge/{badge_or_account}?network=...
   */
  async checkBadgeRest(
    badgeOrAccount: string,
    network?: ConcordiumNetwork,
  ): Promise<CheckBadgeResult> {
    const qs = network ? `?network=${encodeURIComponent(network)}` : '';
    const url = `${this.restBaseUrl}/v1/check-badge/${encodeURIComponent(badgeOrAccount)}${qs}`;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`GET ${url} failed with HTTP ${res.status}`);
    }
    const raw = (await res.json()) as Record<string, unknown>;
    return {
      badgeValid: Boolean(raw.badge_valid),
      checks: raw.checks as Record<string, boolean> | undefined,
      issues: raw.issues as CheckBadgeResult['issues'],
      raw,
    };
  }
}
