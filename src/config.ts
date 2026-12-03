export type ConcordiumNetwork = 'testnet' | 'mainnet' | 'devnet';

export interface AppConfig {
  network: ConcordiumNetwork;
  caip2ChainId: string;
  grpcHost: string;
  grpcPort: number;
  grpcTls: boolean;
  walletProxyUrl: string;
  mcpUrl: string;
  mcpRestBaseUrl: string;
  indexerUrl: string;
  cis8004Contract: {
    index: bigint;
    subindex: bigint;
  };
  cis8Contract: {
    index: bigint;
    subindex: bigint;
  };
  ownerAccount: string;
  agent: {
    name: string;
    description: string;
    version: string;
    providerOrg: string;
    providerUrl: string;
    cardPublicUrl: string;
    a2aEndpointUrl: string;
  };
  cardHostPort: number;
  cardOutputPath: string;
  dryRun: boolean;
  existingTokenId?: string;
  existingBadgeAddress?: string;
}

const CAIP2_BY_NETWORK: Record<ConcordiumNetwork, string> = {
  mainnet: 'ccd:9dd9ca4d19e9393877d2c44b70f89acb',
  testnet: 'ccd:4221332d34e1694168c2a0c0b3fd0f27',
  // TODO: Confirm devnet CAIP-2 genesis prefix if devnet is ever used.
  devnet: 'ccd:devnet-unconfirmed',
};

function parseNetwork(value: string | undefined): ConcordiumNetwork {
  if (value === 'mainnet' || value === 'testnet' || value === 'devnet') {
    return value;
  }
  return 'testnet';
}

function parseBigInt(value: string | undefined, fallback: bigint): bigint {
  if (!value) return fallback;
  return BigInt(value);
}

/**
 * Loads non-secret runtime configuration from process.env.
 * Secrets (seed phrases, private keys, .export wallet files) are intentionally
 * excluded here and must only be handled by a dedicated WalletSigner implementation.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const network = parseNetwork(env.CONCORDIUM_NETWORK);
  const defaultCis8004Index = network === 'mainnet' ? 10082n : 12802n;
  const defaultCis8Index = network === 'mainnet' ? 10081n : 12801n;

  return {
    network,
    caip2ChainId: CAIP2_BY_NETWORK[network],
    grpcHost: env.CONCORDIUM_GRPC_HOST ?? 'grpc.testnet.concordium.com',
    grpcPort: Number(env.CONCORDIUM_GRPC_PORT ?? '20000'),
    grpcTls: (env.CONCORDIUM_GRPC_TLS ?? 'true') !== 'false',
    walletProxyUrl:
      env.CONCORDIUM_WALLET_PROXY_URL ?? 'https://wallet-proxy.testnet.concordium.com',
    mcpUrl: env.CONCORDIUM_MCP_URL ?? 'https://agent-registry-mcp.concordium.com/mcp',
    mcpRestBaseUrl:
      env.CONCORDIUM_MCP_REST_BASE_URL ?? 'https://agent-registry-mcp.concordium.com',
    indexerUrl:
      env.CONCORDIUM_INDEXER_URL ?? 'https://agent-registry-indexer.concordium.com',
    cis8004Contract: {
      index: parseBigInt(env.CIS8004_CONTRACT_INDEX, defaultCis8004Index),
      subindex: parseBigInt(env.CIS8004_CONTRACT_SUBINDEX, 0n),
    },
    cis8Contract: {
      index: parseBigInt(env.CIS8_CONTRACT_INDEX, defaultCis8Index),
      subindex: parseBigInt(env.CIS8_CONTRACT_SUBINDEX, 0n),
    },
    ownerAccount:
      env.CONCORDIUM_OWNER_ACCOUNT ||
      '<PLACEHOLDER_TESTNET_ACCOUNT_ADDRESS>',
    agent: {
      name: env.AGENT_NAME ?? 'Trusted Demo Agent',
      description:
        env.AGENT_DESCRIPTION ??
        'Accountable AI agent demo with Verified by Concordium badge (CIS-8004).',
      version: env.AGENT_VERSION ?? '0.1.0',
      providerOrg: env.AGENT_PROVIDER_ORG ?? 'Demo Team',
      providerUrl: env.AGENT_PROVIDER_URL ?? 'https://example.com',
      cardPublicUrl:
        env.AGENT_CARD_PUBLIC_URL ?? 'https://example.com/.well-known/agent-card.json',
      a2aEndpointUrl: env.AGENT_A2A_ENDPOINT_URL ?? 'https://example.com/a2a/v1',
    },
    cardHostPort: Number(env.CARD_HOST_PORT ?? '8787'),
    cardOutputPath: env.CARD_OUTPUT_PATH ?? './public/.well-known/agent-card.json',
    dryRun: (env.DRY_RUN ?? 'true') !== 'false',
    existingTokenId: env.AGENT_TOKEN_ID || undefined,
    existingBadgeAddress: env.AGENT_BADGE_ADDRESS || undefined,
  };
}
