import type { AppConfig } from '../config.ts';
import type { ConcordiumRegistryMcpClient } from '../mcp/client.ts';
import {
  WalletProxyClient,
  extractMintedTokenIdFromTrace,
  type WalletProxySubmissionStatus,
} from '../network/wallet-proxy.ts';
import type {
  BuildRegisterInput,
  BuildSetAgentUriInput,
  McpContractPayload,
} from '../types/cis8004.ts';
import type {
  SignedTransactionEnvelope,
  UnsignedContractUpdateTx,
  WalletSigner,
} from '../types/signer.ts';

export interface RegisterAgentResult {
  dryRun: boolean;
  payload: McpContractPayload;
  unsignedTx: UnsignedContractUpdateTx;
  signedEnvelope: SignedTransactionEnvelope;
  /** On-chain transaction hash (populated only when DRY_RUN=false and broadcast succeeds) */
  transactionHash?: string;
  /** Newly minted CIS-8004 u64 token_id parsed from finalization events */
  mintedTokenId?: string;
  /** Finalized submission status returned by wallet-proxy */
  finalizationStatus?: WalletProxySubmissionStatus;
}

export interface SetAgentUriResult {
  dryRun: boolean;
  payload: McpContractPayload;
  unsignedTx: UnsignedContractUpdateTx;
  signedEnvelope: SignedTransactionEnvelope;
  /** On-chain transaction hash (populated only when DRY_RUN=false and broadcast succeeds) */
  transactionHash?: string;
  /** Finalized submission status returned by wallet-proxy */
  finalizationStatus?: WalletProxySubmissionStatus;
}

interface RawMcpBuilderResponse {
  parameter_hex?: string;
  hex?: string;
  parameter_json?: unknown;
  schema_json?: unknown;
  contract_address?: {
    index: number | string;
    subindex: number | string;
  };
  receive_name?: string;
  receiveName?: string;
  suggested_energy?: number | string;
  max_energy?: number | string;
}

function parseMcpBuilderPayload(
  toolName: string,
  textPayload: string,
  config: AppConfig,
  defaultReceiveName: string,
): McpContractPayload {
  const parsed = JSON.parse(textPayload) as RawMcpBuilderResponse;
  const hex = parsed.parameter_hex ?? parsed.hex;
  if (!hex) {
    throw new Error(
      `MCP ${toolName} response missing \`parameter_hex\` / \`hex\` parameter bytes`,
    );
  }

  const contractAddress = parsed.contract_address
    ? {
        index: BigInt(parsed.contract_address.index),
        subindex: BigInt(parsed.contract_address.subindex),
      }
    : { ...config.cis8004Contract };

  const receiveName = parsed.receive_name ?? parsed.receiveName ?? defaultReceiveName;
  const maxContractExecutionEnergy = BigInt(
    parsed.suggested_energy ?? parsed.max_energy ?? 30_000,
  );

  return {
    hex,
    schemaJson: parsed.parameter_json ?? parsed.schema_json,
    contractAddress,
    receiveName,
    maxContractExecutionEnergy,
  };
}

/**
 * Step 3A: Request a sign-ready CIS-8004 `register` parameter payload from MCP.
 * The hosted MCP service holds NO private keys and returns wire-encoded parameter bytes.
 */
export async function buildRegisterPayload(
  input: BuildRegisterInput,
  config: AppConfig,
  mcpClient: ConcordiumRegistryMcpClient,
): Promise<McpContractPayload> {
  if (config.dryRun) {
    return {
      // Dry-run placeholder bytes (NOT broadcast)
      hex: '00',
      schemaJson: {
        note: 'DRY_RUN_PLACEHOLDER_CALL_MCP_BUILD_REGISTER_IN_LIVE_MODE',
        agent_uri: input.agentUri,
        metadata_hash_hex: input.metadataHashHex,
        sender: input.sender,
      },
      contractAddress: { ...config.cis8004Contract },
      receiveName: 'CIS-8004.register',
      maxContractExecutionEnergy: 30_000n,
    };
  }

  const mcpResult = await mcpClient.callTool('build_register', {
    network: input.network,
    sender: input.sender,
    agent_uri: input.agentUri,
    metadata_hash_hex: input.metadataHashHex,
    ...(input.externalReference
      ? { external_reference: input.externalReference }
      : {}),
    ...(input.initialMetadata ? { initial_metadata: input.initialMetadata } : {}),
  });

  if (mcpResult.isError) {
    const errText = mcpResult.content?.find((c) => c.type === 'text')?.text;
    throw new Error(`MCP build_register error: ${errText ?? JSON.stringify(mcpResult)}`);
  }

  const textPayload = mcpResult.content?.find((c) => c.type === 'text')?.text;
  if (!textPayload) {
    throw new Error('MCP build_register returned no text payload');
  }

  return parseMcpBuilderPayload(
    'build_register',
    textPayload,
    config,
    'CIS-8004.register',
  );
}

/**
 * Requests a sign-ready CIS-8004 `setAgentURI` parameter payload from MCP.
 */
export async function buildSetAgentUriPayload(
  input: BuildSetAgentUriInput,
  config: AppConfig,
  mcpClient: ConcordiumRegistryMcpClient,
): Promise<McpContractPayload> {
  if (config.dryRun) {
    return {
      hex: '00',
      schemaJson: {
        note: 'DRY_RUN_PLACEHOLDER_CALL_MCP_BUILD_SET_AGENT_URI_IN_LIVE_MODE',
        token_id: String(input.tokenId),
        agent_uri: input.agentUri ?? null,
        metadata_hash_hex: input.metadataHashHex ?? null,
        sender: input.sender,
      },
      contractAddress: { ...config.cis8004Contract },
      receiveName: 'CIS-8004.setAgentURI',
      maxContractExecutionEnergy: 30_000n,
    };
  }

  const args: Record<string, unknown> = {
    network: input.network,
    token_id: String(input.tokenId),
  };
  if (input.sender) args.sender = input.sender;
  if (input.agentUri !== undefined) args.agent_uri = input.agentUri;
  if (input.metadataHashHex !== undefined) {
    args.metadata_hash_hex = input.metadataHashHex;
  }

  const mcpResult = await mcpClient.callTool('build_set_agent_uri', args);

  if (mcpResult.isError) {
    const errText = mcpResult.content?.find((c) => c.type === 'text')?.text;
    throw new Error(
      `MCP build_set_agent_uri error: ${errText ?? JSON.stringify(mcpResult)}`,
    );
  }

  const textPayload = mcpResult.content?.find((c) => c.type === 'text')?.text;
  if (!textPayload) {
    throw new Error('MCP build_set_agent_uri returned no text payload');
  }

  return parseMcpBuilderPayload(
    'build_set_agent_uri',
    textPayload,
    config,
    'CIS-8004.setAgentURI',
  );
}

async function signAndSubmitContractUpdate(params: {
  config: AppConfig;
  signer: WalletSigner;
  walletProxy: WalletProxyClient;
  payload: McpContractPayload;
  sender: string;
}): Promise<{
  dryRun: boolean;
  unsignedTx: UnsignedContractUpdateTx;
  signedEnvelope: SignedTransactionEnvelope;
  transactionHash?: string;
  finalizationStatus?: WalletProxySubmissionStatus;
}> {
  const { config, signer, walletProxy, payload, sender } = params;

  const nonce = config.dryRun
    ? 0n
    : (await walletProxy.getAccountNonce(sender)).nonce;
  const expiryEpochSeconds = BigInt(Math.floor(Date.now() / 1000) + 300);

  const unsignedTx: UnsignedContractUpdateTx = {
    network: config.network,
    sender,
    nonce,
    expiryEpochSeconds,
    contractAddress: payload.contractAddress,
    receiveName: payload.receiveName,
    amountMicroCcd: 0n,
    maxContractExecutionEnergy: payload.maxContractExecutionEnergy,
    parameterHex: payload.hex,
  };

  const signedEnvelope = await signer.signContractUpdate(unsignedTx);

  if (config.dryRun || signedEnvelope.dryRun) {
    return {
      dryRun: true,
      unsignedTx,
      signedEnvelope,
    };
  }

  if (!signedEnvelope.rawBlockItemHex) {
    throw new Error(
      `Signer (${signedEnvelope.signerKind}) did not return rawBlockItemHex for wallet-proxy submission`,
    );
  }

  const rawBlockItem = Buffer.from(signedEnvelope.rawBlockItemHex, 'hex');
  const transactionHash = await walletProxy.submitRawTransaction(rawBlockItem);
  const finalizationStatus = await walletProxy.waitForFinalization(transactionHash);

  return {
    dryRun: false,
    unsignedTx,
    signedEnvelope,
    transactionHash,
    finalizationStatus,
  };
}

/**
 * Step 3B: Build the unsigned UpdateContract (`CIS-8004.register`) transaction,
 * sign via WalletSigner, and (in live mode) submit via WalletProxy HTTPS REST API
 * (`PUT /v0/submitRawTransaction/`) and await finalization.
 */
export async function registerAgentStep(params: {
  config: AppConfig;
  mcpClient: ConcordiumRegistryMcpClient;
  signer: WalletSigner;
  agentUri: string;
  metadataHashHex: string;
  walletProxy?: WalletProxyClient;
}): Promise<RegisterAgentResult> {
  const { config, mcpClient, signer, agentUri, metadataHashHex } = params;
  const walletProxy = params.walletProxy ?? new WalletProxyClient(config.walletProxyUrl);
  const sender = await signer.getAccountAddress();

  const payload = await buildRegisterPayload(
    {
      network: config.network,
      sender,
      agentUri,
      metadataHashHex,
    },
    config,
    mcpClient,
  );

  const submitted = await signAndSubmitContractUpdate({
    config,
    signer,
    walletProxy,
    payload,
    sender,
  });

  const mintedTokenId = submitted.finalizationStatus
    ? extractMintedTokenIdFromTrace(submitted.finalizationStatus.trace)
    : undefined;

  return {
    dryRun: submitted.dryRun,
    payload,
    unsignedTx: submitted.unsignedTx,
    signedEnvelope: submitted.signedEnvelope,
    transactionHash: submitted.transactionHash,
    mintedTokenId,
    finalizationStatus: submitted.finalizationStatus,
  };
}

/**
 * Step 3C (Post-mint): Update an existing agent's on-chain `agent_uri` and/or
 * `metadata_hash` via `CIS-8004.setAgentURI` over WalletProxy HTTPS REST API.
 */
export async function setAgentUriStep(params: {
  config: AppConfig;
  mcpClient: ConcordiumRegistryMcpClient;
  signer: WalletSigner;
  tokenId: string | number;
  agentUri?: string | null;
  metadataHashHex?: string | null;
  walletProxy?: WalletProxyClient;
}): Promise<SetAgentUriResult> {
  const { config, mcpClient, signer, tokenId, agentUri, metadataHashHex } = params;
  const walletProxy = params.walletProxy ?? new WalletProxyClient(config.walletProxyUrl);
  const sender = await signer.getAccountAddress();

  const payload = await buildSetAgentUriPayload(
    {
      network: config.network,
      tokenId,
      sender,
      agentUri,
      metadataHashHex,
    },
    config,
    mcpClient,
  );

  const submitted = await signAndSubmitContractUpdate({
    config,
    signer,
    walletProxy,
    payload,
    sender,
  });

  return {
    dryRun: submitted.dryRun,
    payload,
    unsignedTx: submitted.unsignedTx,
    signedEnvelope: submitted.signedEnvelope,
    transactionHash: submitted.transactionHash,
    finalizationStatus: submitted.finalizationStatus,
  };
}
