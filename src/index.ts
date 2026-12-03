import { loadConfig } from './config.ts';
import { ConcordiumRegistryMcpClient } from './mcp/client.ts';
import { DryRunWalletSigner, type WalletSigner } from './types/signer.ts';
import { LocalWalletExportSigner } from './signers/local-wallet-export.ts';
import { buildAgentCardStep } from './flow/01-build-card.ts';
import { writeAgentCardForHosting } from './flow/02-host-card.ts';
import { registerAgentStep } from './flow/03-register.ts';
import { verifyAgentStep } from './flow/04-verify.ts';

async function main(): Promise<void> {
  const config = loadConfig();
  const mcpClient = new ConcordiumRegistryMcpClient(
    config.mcpUrl,
    config.mcpRestBaseUrl,
  );

  // Safe default signer: holds NO private keys or seeds.
  // When running live (`DRY_RUN=false`), provide CONCORDIUM_WALLET_EXPORT_PATH
  // pointing to a chmod-600 wallet export file outside the repository.
  const walletExportPath = process.env.CONCORDIUM_WALLET_EXPORT_PATH;
  const signer: WalletSigner =
    !config.dryRun && walletExportPath
      ? new LocalWalletExportSigner(walletExportPath)
      : new DryRunWalletSigner(config.ownerAccount);

  console.log('=== Concordium Trusted Agent Flow (CIS-8004) ===');
  console.log(
    JSON.stringify(
      {
        network: config.network,
        dryRun: config.dryRun,
        cis8004Contract: `${config.cis8004Contract.index},${config.cis8004Contract.subindex}`,
        mcpUrl: config.mcpUrl,
      },
      null,
      2,
    ),
  );

  // Step 1: Build Agent Card + canonical SHA-256 hash
  const builtCard = await buildAgentCardStep({
    config,
    mcpClient,
    skills: [
      {
        id: 'verify-trust',
        name: 'Verify Agent Trust',
        description:
          'Demonstrates an accountable AI agent anchored to a verified Concordium identity via CIS-8004.',
        tags: ['concordium', 'cis-8004', 'a2a', 'erc-8004'],
      },
    ],
  });
  console.log('\n[Step 1] Agent Card built:', {
    source: builtCard.source,
    name: builtCard.card.name,
    metadataHashHex: builtCard.metadataHashHex,
  });

  // Step 2: Persist exact bytes for static hosting
  const hosted = await writeAgentCardForHosting(builtCard, config);
  console.log('\n[Step 2] Agent Card prepared for hosting:', {
    writtenFilePath: hosted.writtenFilePath,
    byteLength: hosted.byteLength,
    verifiedSha256Hex: hosted.verifiedSha256Hex,
    publicAgentUri: hosted.publicAgentUri,
  });

  // Step 3: Build CIS-8004 register payload + sign via WalletSigner interface
  const registration = await registerAgentStep({
    config,
    mcpClient,
    signer,
    agentUri: hosted.publicAgentUri,
    metadataHashHex: hosted.verifiedSha256Hex,
  });
  console.log('\n[Step 3] CIS-8004 registration prepared:', {
    dryRun: registration.dryRun,
    signerKind: registration.signedEnvelope.signerKind,
    contract: `${registration.payload.contractAddress.index},${registration.payload.contractAddress.subindex}`,
    receiveName: registration.payload.receiveName,
  });

  // Step 4: Verify Agent Card & Concordium Badge
  const verification = await verifyAgentStep({
    config,
    mcpClient,
    tokenId: registration.mintedTokenId,
  });
  console.log('\n[Step 4] Verification:', verification);
}

main().catch((err) => {
  console.error('[fatal]', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
