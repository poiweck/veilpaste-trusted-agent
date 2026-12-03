import { createHash } from 'node:crypto';
import type { AppConfig } from '../config.ts';
import type { ConcordiumRegistryMcpClient } from '../mcp/client.ts';
import {
  CONCORDIUM_BADGE_EXTENSION_URI,
  ERC8004_REGISTRATION_TYPE,
  type AgentCardDocument,
  type AgentSkill,
  type BuiltAgentCard,
} from '../types/agent-card.ts';

export interface BuildAgentCardOptions {
  config: AppConfig;
  mcpClient: ConcordiumRegistryMcpClient;
  skills: AgentSkill[];
  /** Optional token ID if regenerating/updating an already-minted agent card */
  tokenId?: number;
  /** Optional Base58Check badge short-form address if already minted */
  badgeShortAddress?: string;
}

/**
 * Computes the hex-encoded SHA-256 hash of exact UTF-8 bytes.
 * On-chain `metadata_hash` in CIS-8004 must match the exact served HTTP response bytes.
 */
export function computeSha256Hex(rawUtf8: string): string {
  return createHash('sha256').update(Buffer.from(rawUtf8, 'utf8')).digest('hex');
}

/**
 * Step 1: Build the combined ERC-8004 + A2A v1.0 Agent Card and its SHA-256 hash.
 *
 * - In `DRY_RUN=true` mode, builds a spec-compliant local preview card matching
 *   https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/agent-card.html
 * - In `DRY_RUN=false` mode, invokes Concordium's hosted MCP `build_agent_card` tool.
 */
export async function buildAgentCardStep(
  options: BuildAgentCardOptions,
): Promise<BuiltAgentCard> {
  const { config, mcpClient, skills, tokenId, badgeShortAddress } = options;

  if (!config.dryRun) {
    // Verified against hosted MCP `tools/list` schema for `build_agent_card`.
    const mcpResult = await mcpClient.callTool('build_agent_card', {
      network: config.network,
      name: config.agent.name,
      description: config.agent.description,
      version: config.agent.version,
      owner_account: config.ownerAccount,
      agent_uri: config.agent.cardPublicUrl,
      provider: {
        organization: config.agent.providerOrg,
        url: config.agent.providerUrl,
      },
      skills,
      token_id: tokenId ?? null,
    });

    if (mcpResult.isError) {
      const errText = mcpResult.content?.find((c) => c.type === 'text')?.text;
      throw new Error(`MCP build_agent_card error: ${errText ?? JSON.stringify(mcpResult)}`);
    }

    const textPayload = mcpResult.content?.find((c) => c.type === 'text')?.text;
    if (!textPayload) {
      throw new Error('MCP build_agent_card returned no text payload');
    }

    const parsed = JSON.parse(textPayload) as {
      agent_card_json?: string;
      card?: AgentCardDocument;
      card_json?: string;
      metadata_hash_hex?: string;
      token_address?: string | null;
      notes?: string[];
    };

    const canonicalJson =
      parsed.agent_card_json ??
      parsed.card_json ??
      JSON.stringify(parsed.card ?? parsed, null, 2);
    const card = (parsed.card ?? JSON.parse(canonicalJson)) as AgentCardDocument;
    const metadataHashHex = parsed.metadata_hash_hex ?? computeSha256Hex(canonicalJson);

    return {
      card,
      canonicalJson,
      metadataHashHex,
      tokenAddress: parsed.token_address ?? null,
      notes: parsed.notes,
      source: 'mcp',
    };
  }

  // Local dry-run preview conforming to the official combined ERC-8004 + A2A v1.0 schema.
  const cis8004Caip10 = `${config.caip2ChainId}:${config.cis8004Contract.index}.${config.cis8004Contract.subindex}`;
  const cis8Caip10 = `${config.caip2ChainId}:${config.cis8Contract.index}.${config.cis8Contract.subindex}`;
  const shortBadge = badgeShortAddress ?? '<PENDING_TOKEN_ADDRESS_AFTER_MINT>';

  const card: AgentCardDocument = {
    type: ERC8004_REGISTRATION_TYPE,
    name: config.agent.name,
    description: config.agent.description,
    version: config.agent.version,
    provider: {
      organization: config.agent.providerOrg,
      url: config.agent.providerUrl,
    },
    supportedInterfaces: [
      {
        url: config.agent.a2aEndpointUrl,
        protocolBinding: 'HTTP+JSON',
        protocolVersion: '1.0',
      },
    ],
    capabilities: {
      streaming: false,
      pushNotifications: false,
      extensions: [
        {
          uri: CONCORDIUM_BADGE_EXTENSION_URI,
          description:
            'Verified by Concordium badge — on-chain agent identity in a CIS-8004 registry',
          required: false,
          params: {
            tokenAddress: `${config.caip2ChainId}/cis-2:${shortBadge}`,
            owner: {
              account: `${config.caip2ChainId}:${config.ownerAccount}`,
            },
            contracts: {
              cis8004: cis8004Caip10,
              cis8: cis8Caip10,
            },
            verify:
              'Resolve tokenAddress via CIS-8004 agent_of; confirm owner + status is Active + card SHA-256 equals metadata_hash.',
            verification: {
              service: 'Concordium Agent Registry',
              verifyUrl: `${config.mcpRestBaseUrl}/v1/badge-check/${shortBadge}`,
              mcp: config.mcpUrl,
              docs: 'https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/concordium-badge.html',
            },
          },
        },
      ],
    },
    defaultInputModes: ['text/plain'],
    defaultOutputModes: ['text/plain'],
    skills,
    services: [
      {
        name: 'A2A',
        endpoint: config.agent.cardPublicUrl,
        version: '1.0',
      },
    ],
    x402Support: false,
    active: true,
    registrations:
      tokenId !== undefined
        ? [{ agentId: tokenId, agentRegistry: cis8004Caip10 }]
        : [],
  };

  const canonicalJson = JSON.stringify(card, null, 2) + '\n';
  const metadataHashHex = computeSha256Hex(canonicalJson);

  return {
    card,
    canonicalJson,
    metadataHashHex,
    source: 'local-dry-run',
  };
}
