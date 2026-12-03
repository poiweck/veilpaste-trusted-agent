/**
 * WalletSigner abstraction layer.
 *
 * Design rule: Application and flow code NEVER reads seed phrases, private keys,
 * or .export wallet files directly. All cryptographic signing is delegated behind
 * this interface so the project can seamlessly swap between:
 *  - DryRunWalletSigner (local testing, zero secrets)
 *  - LocalWalletExportSigner (hackathon Testnet using @concordium/web-sdk parseWallet + buildAccountSigner)
 *  - BrowserWalletSigner (Concordium Wallet for Web / WalletConnect)
 *  - ProductionKmsOrWaasSigner (Dfns / Tether WDK / Cloud HSM for Path to Production)
 */

export interface UnsignedContractUpdateTx {
  network: 'testnet' | 'mainnet' | 'devnet';
  sender: string;
  nonce: bigint;
  expiryEpochSeconds: bigint;
  contractAddress: {
    index: bigint;
    subindex: bigint;
  };
  receiveName: string;
  amountMicroCcd: bigint;
  maxContractExecutionEnergy: bigint;
  /** Hex-encoded serialized contract parameter from MCP build_register / build_set_agent_uri */
  parameterHex: string;
}

export interface SignedTransactionEnvelope {
  /** Serialized signature structure compatible with @concordium/web-sdk */
  signaturePayload: unknown;
  /**
   * Serialized BareBlockItem bytes (hex-encoded, without leading version byte 0x00)
   * ready for submission to wallet-proxy `PUT /v0/submitRawTransaction/`.
   */
  rawBlockItemHex?: string;
  /** Signer strategy identifier for audit logging */
  signerKind: string;
  /** True when produced by a non-broadcasting dry-run signer */
  dryRun: boolean;
}

export interface WalletSigner {
  readonly kind: string;

  /** Returns the public Concordium Base58Check account address controlled by this signer. */
  getAccountAddress(): Promise<string>;

  /**
   * Signs an unsigned UpdateContract transaction.
   * Implementations MUST request appropriate user/policy approval in production
   * and NEVER log private key material.
   */
  signContractUpdate(tx: UnsignedContractUpdateTx): Promise<SignedTransactionEnvelope>;
}

/**
 * Safe placeholder signer for offline dry-runs.
 * Holds NO secrets and refuses live on-chain broadcast.
 */
export class DryRunWalletSigner implements WalletSigner {
  readonly kind = 'dry-run';
  private readonly publicAccountAddress: string;

  constructor(publicAccountAddress: string) {
    this.publicAccountAddress = publicAccountAddress;
  }

  async getAccountAddress(): Promise<string> {
    return this.publicAccountAddress;
  }

  async signContractUpdate(
    tx: UnsignedContractUpdateTx,
  ): Promise<SignedTransactionEnvelope> {
    return {
      signaturePayload: {
        note: 'DRY_RUN_SIGNATURE_PLACEHOLDER',
        sender: tx.sender,
        receiveName: tx.receiveName,
        parameterLengthBytes: tx.parameterHex.length / 2,
      },
      signerKind: this.kind,
      dryRun: true,
    };
  }
}
