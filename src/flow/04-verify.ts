import type { AppConfig } from '../config.ts';
import type { ConcordiumRegistryMcpClient } from '../mcp/client.ts';
import type { CheckBadgeResult, VerifyAgentCardResult } from '../types/cis8004.ts';

export interface VerificationSummary {
  dryRun: boolean;
  verifyCard?: VerifyAgentCardResult;
  checkBadge?: CheckBadgeResult;
  note: string;
}

/**
 * Step 4: Verify the registered Agent Card & Verified by Concordium badge.
 *
 * Uses Concordium's hosted REST/MCP verification endpoints:
 * - GET /v1/verify-agent-card/{badge} (MCP twin: `verify_agent_card`)
 * - GET /v1/check-badge/{badge}       (MCP twin: `check_badge`, alias `/v1/badge-check/{id}`)
 */
export async function verifyAgentStep(params: {
  config: AppConfig;
  mcpClient: ConcordiumRegistryMcpClient;
  badgeAddress?: string;
  tokenId?: string;
}): Promise<VerificationSummary> {
  const { config, mcpClient, badgeAddress, tokenId } = params;
  const targetBadge = badgeAddress ?? config.existingBadgeAddress;
  const targetTokenId = tokenId ?? config.existingTokenId;

  if (config.dryRun || (!targetBadge && !targetTokenId)) {
    return {
      dryRun: true,
      note:
        'Dry-run verification skipped remote check. After minting on Testnet, set AGENT_BADGE_ADDRESS (or pass tokenAddress) and run with DRY_RUN=false to verify on-chain hash match and badge validity.',
    };
  }

  if (targetBadge) {
    // REST endpoints are read-only, unauthenticated, and return identical verdicts to MCP tools.
    const [verifyCard, checkBadge] = await Promise.all([
      mcpClient.verifyAgentCardRest(targetBadge, {
        network: config.network,
        fetch: true,
      }),
      mcpClient.checkBadgeRest(targetBadge, config.network),
    ]);

    return {
      dryRun: false,
      verifyCard,
      checkBadge,
      note: `Verified via REST twin endpoints for badge ${targetBadge}`,
    };
  }

  // Fallback: call MCP `verify_agent_card` directly by numeric token_id.
  // TODO: Confirm exact MCP `verify_agent_card` argument schema via `tools/list`.
  const mcpResult = await mcpClient.callTool('verify_agent_card', {
    network: config.network,
    token_id: Number(targetTokenId),
  });

  return {
    dryRun: false,
    verifyCard: {
      network: config.network,
      tokenId: String(targetTokenId),
      onChainUri: null,
      onChainHashHex: null,
      match: null,
      raw: mcpResult,
    },
    note: `Verified via MCP verify_agent_card for token_id=${targetTokenId}`,
  };
}
