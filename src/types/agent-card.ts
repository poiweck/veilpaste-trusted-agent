/**
 * Combined ERC-8004 (Trustless Agents) + A2A v1.0 Agent Card types.
 * Reference:
 * - https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/agent-card.html
 * - https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/concordium-badge.html
 */

export const ERC8004_REGISTRATION_TYPE =
  'https://eips.ethereum.org/EIPS/eip-8004#registration-v1' as const;

export const CONCORDIUM_BADGE_EXTENSION_URI =
  'https://docs.concordium.com/a2a-extensions/concordium-badge/v1' as const;

export interface AgentSkill {
  id: string;
  name: string;
  description: string;
  tags: string[];
}

export interface AgentServiceEndpoint {
  name: string;
  endpoint: string;
  version: string;
}

export interface A2ASupportedInterface {
  url: string;
  protocolBinding: string;
  protocolVersion: string;
}

export interface ConcordiumBadgeParams {
  /** CAIP-19 token address, e.g. ccd:<genesis32>/cis-2:<base58> */
  tokenAddress: string;
  owner: {
    /** CAIP-10 account address */
    account: string;
  };
  contracts: {
    /** CAIP-10 CIS-8004 contract address */
    cis8004: string;
    /** CAIP-10 CIS-8 contract address */
    cis8: string;
  };
  verify: string;
  verification: {
    service: string;
    verifyUrl: string;
    mcp: string;
    docs: string;
  };
}

export interface ConcordiumBadgeExtension {
  uri: typeof CONCORDIUM_BADGE_EXTENSION_URI;
  description: string;
  required: boolean;
  params: ConcordiumBadgeParams;
}

export interface Erc8004RegistrationEntry {
  agentId: number;
  /** CAIP-10 contract address */
  agentRegistry: string;
}

export interface AgentCardDocument {
  type: typeof ERC8004_REGISTRATION_TYPE;
  name: string;
  description: string;
  image?: string;
  version: string;
  provider?: {
    organization: string;
    url: string;
  };
  supportedInterfaces: A2ASupportedInterface[];
  capabilities: {
    streaming: boolean;
    pushNotifications: boolean;
    extensions: ConcordiumBadgeExtension[];
  };
  defaultInputModes: string[];
  defaultOutputModes: string[];
  skills: AgentSkill[];
  services: AgentServiceEndpoint[];
  x402Support: boolean;
  active: boolean;
  registrations: Erc8004RegistrationEntry[];
  documentationUrl?: string;
}

export interface BuiltAgentCard {
  /** Parsed Agent Card document */
  card: AgentCardDocument;
  /**
   * Canonical raw JSON string.
   * IMPORTANT: Must be hosted byte-for-byte without reformatting so SHA-256 matches on-chain.
   */
  canonicalJson: string;
  /** Hex-encoded SHA-256 hash of canonicalJson UTF-8 bytes (64 hex chars) */
  metadataHashHex: string;
  /** Base58Check CIS-2 token address (badge) returned by MCP when token_id is set */
  tokenAddress?: string | null;
  /** Informational notes returned by MCP build_agent_card */
  notes?: string[];
  /** Whether produced by live MCP build_agent_card or local dry-run scaffold */
  source: 'mcp' | 'local-dry-run';
}
