export interface WalletProxyNonceResponse {
  allFinal: boolean;
  nonce: bigint;
}

export interface WalletProxyTraceEntry {
  type?: string;
  address?: {
    index: number;
    subindex: number;
  };
  receiveName?: string;
  events?: string[];
  [key: string]: unknown;
}

export interface WalletProxySubmissionStatus {
  status: string;
  outcome?: string;
  blockHashes?: string[];
  cost?: string;
  sender?: string;
  transactionHash?: string;
  rejectReason?: unknown;
  trace?: WalletProxyTraceEntry[];
  [key: string]: unknown;
}

/**
 * HTTPS REST client for Concordium Wallet Proxy (`wallet-proxy.testnet.concordium.com`).
 * Uses HTTPS port 443 exclusively (no gRPC port 20000 connections).
 */
export class WalletProxyClient {
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async getAccountNonce(accountAddress: string): Promise<WalletProxyNonceResponse> {
    const url = `${this.baseUrl}/v0/accNonce/${encodeURIComponent(accountAddress)}`;
    const res = await fetch(url);
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`WalletProxy GET /v0/accNonce failed (${res.status}): ${text}`);
    }
    const json = (await res.json()) as { allFinal: boolean; nonce: number | string };
    return {
      allFinal: Boolean(json.allFinal),
      nonce: BigInt(json.nonce),
    };
  }

  async getAccountBalance(accountAddress: string): Promise<Record<string, unknown>> {
    const url = `${this.baseUrl}/v0/accBalance/${encodeURIComponent(accountAddress)}`;
    const res = await fetch(url);
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`WalletProxy GET /v0/accBalance failed (${res.status}): ${text}`);
    }
    return (await res.json()) as Record<string, unknown>;
  }

  /**
   * Submits a raw BareBlockItem (without leading version byte) to `PUT /v0/submitRawTransaction/`.
   * Returns the node-assigned transaction hash (`submissionId`).
   */
  async submitRawTransaction(rawBlockItem: Uint8Array): Promise<string> {
    const url = `${this.baseUrl}/v0/submitRawTransaction/`;
    const body = Buffer.from(rawBlockItem);
    const res = await fetch(url, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/octet-stream',
      },
      body,
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(
        `WalletProxy PUT /v0/submitRawTransaction/ failed (${res.status}): ${text}`,
      );
    }
    const parsed = JSON.parse(text) as { submissionId?: string };
    if (!parsed.submissionId) {
      throw new Error(
        `WalletProxy submitRawTransaction response missing submissionId: ${text}`,
      );
    }
    return parsed.submissionId;
  }

  /**
   * Checks transaction status via `GET /v0/submissionStatus/{txHash}`
   * (with fallback check on `/v0/transactionStatus/{txHash}` if ever enabled).
   */
  async getSubmissionStatus(txHash: string): Promise<WalletProxySubmissionStatus> {
    const url = `${this.baseUrl}/v0/submissionStatus/${encodeURIComponent(txHash)}`;
    const res = await fetch(url);
    if (!res.ok) {
      const text = await res.text();
      throw new Error(
        `WalletProxy GET /v0/submissionStatus/${txHash} failed (${res.status}): ${text}`,
      );
    }
    return (await res.json()) as WalletProxySubmissionStatus;
  }

  /**
   * Polls `/v0/submissionStatus/{txHash}` until the transaction is finalized.
   * Throws immediately if the transaction is finalized with `outcome === 'reject'`.
   */
  async waitForFinalization(
    txHash: string,
    options?: { pollIntervalMs?: number; timeoutMs?: number },
  ): Promise<WalletProxySubmissionStatus> {
    const pollIntervalMs = options?.pollIntervalMs ?? 2_000;
    const timeoutMs = options?.timeoutMs ?? 90_000;
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      const status = await this.getSubmissionStatus(txHash);
      if (status.status === 'finalized') {
        if (status.outcome && status.outcome !== 'success') {
          throw new Error(
            `Transaction ${txHash} finalized with outcome=${status.outcome}: ${JSON.stringify(status.rejectReason ?? status)}`,
          );
        }
        return status;
      }
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }

    throw new Error(
      `Timed out after ${timeoutMs}ms waiting for finalization of ${txHash}`,
    );
  }
}

/**
 * Extracts a newly minted CIS-8004 u64 `token_id` from contract update trace events.
 *
 * CIS-8004 emits:
 * - Tag `0xf0` (Registered): `f0` + `08` (8-byte token_id length) + `<8-byte LE u64 token_id>` + ...
 * - Tag `0xfe` (CIS-2 Mint): `fe` + `08` (8-byte token_id length) + `<8-byte LE u64 token_id>` + ...
 */
export function extractMintedTokenIdFromTrace(
  trace: WalletProxyTraceEntry[] | undefined,
): string | undefined {
  if (!trace) return undefined;

  const parseEventHex = (hex: string, expectedTag: number): string | undefined => {
    const bytes = Buffer.from(hex, 'hex');
    if (bytes.length < 10) return undefined;
    if (bytes[0] !== expectedTag) return undefined;
    const tokenIdLen = bytes[1];
    if (tokenIdLen !== 8) return undefined;
    const tokenId = bytes.readBigUInt64LE(2);
    return tokenId.toString();
  };

  // Prefer CIS-8004 Registered event (0xf0), then fall back to CIS-2 Mint event (0xfe).
  for (const tag of [0xf0, 0xfe]) {
    for (const entry of trace) {
      for (const eventHex of entry.events ?? []) {
        const tokenId = parseEventHex(eventHex, tag);
        if (tokenId !== undefined) return tokenId;
      }
    }
  }

  return undefined;
}
