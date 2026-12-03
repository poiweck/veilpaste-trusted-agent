import type { ConcordiumNetwork } from '../config.ts';

/**
 * CIS-8004 & Concordium Agent Registry MCP payload types.
 * Reference:
 * - https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/cis-8004.html
 * - https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/mcp-service.html
 */

export interface Cis8ExternalReference {
  kind: 'Cis8';
  contractIndex: bigint;
  contractSubindex: bigint;
  externalNamespace: string;
  externalKeyType: string;
  externalPublicKeyHex: string;
}

export interface BuildRegisterInput {
  network: ConcordiumNetwork;
  /** Concordium Base58Check account address that will sign & own the agent NFT */
  sender: string;
  /** Public HTTPS URL where canonical agent-card.json is served */
  agentUri: string;
  /** 64-char hex SHA-256 hash of the exact bytes served at agentUri */
  metadataHashHex: string;
  /** Optional CIS-8 cross-chain key binding reference */
  externalReference?: Cis8ExternalReference;
  /** Optional initial on-chain key-value metadata */
  initialMetadata?: Array<{ key: string; value_hex: string }>;
}

export interface BuildSetAgentUriInput {
  network: ConcordiumNetwork;
  /** Minted CIS-8004 token_id (decimal string or non-negative integer) */
  tokenId: string | number;
  /** Optional Concordium Base58Check sender account address */
  sender?: string;
  /** Public HTTPS URL where canonical agent-card.json is served */
  agentUri?: string | null;
  /** 64-char hex SHA-256 hash of the exact bytes served at agentUri */
  metadataHashHex?: string | null;
}

/**
 * Output of CIS-8004 MCP builder tools (e.g. build_register, build_set_agent_uri).
 * Confirmed live MCP fields: `{ network, contract_address, receive_name, parameter_json, parameter_hex, suggested_energy, sender }`.
 */
export interface McpContractPayload {
  /** Wire-encoded CIS-8004 contract parameter bytes (hex) */
  hex: string;
  /** Human-readable schema JSON returned by MCP for inspection/display */
  schemaJson?: unknown;
  /** Target contract address */
  contractAddress: {
    index: bigint;
    subindex: bigint;
  };
  /** Contract entrypoint receiveName (e.g. `CIS-8004.register`, `CIS-8004.setAgentURI`) */
  receiveName: string;
  /** Recommended max execution energy (NRG) */
  maxContractExecutionEnergy: bigint;
}

export interface VerifyAgentCardResult {
  network: string;
  tokenId: string;
  onChainUri: string | null;
  onChainHashHex: string | null;
  fetchedHashHex?: string | null;
  match: boolean | null;
  raw?: unknown;
}

export interface CheckBadgeResult {
  badgeValid: boolean;
  checks?: Record<string, boolean>;
  issues?: Array<{
    severity: string;
    field: string;
    message: string;
    expected?: string;
    actual?: string;
  }>;
  raw?: unknown;
}
