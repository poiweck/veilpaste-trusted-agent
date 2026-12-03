import { readFile } from 'node:fs/promises';
import {
  AccountAddress,
  CcdAmount,
  ContractAddress,
  Energy,
  Parameter,
  ReceiveName,
  SequenceNumber,
  Transaction,
  TransactionExpiry,
  buildAccountSigner,
  parseWallet,
  type AccountSigner,
} from '@concordium/web-sdk';
import type {
  SignedTransactionEnvelope,
  UnsignedContractUpdateTx,
  WalletSigner,
} from '../types/signer.ts';

/**
 * Concrete WalletSigner backed by a Concordium wallet export JSON file
 * (e.g. `testnet-account.export.json` kept outside the repo with chmod 600).
 *
 * Security rule: NEVER logs, prints, or returns private key material.
 */
export class LocalWalletExportSigner implements WalletSigner {
  readonly kind = 'local-wallet-export';
  private readonly walletExportPath: string;
  private cachedAddress?: string;
  private cachedSigner?: AccountSigner;

  constructor(walletExportPath: string) {
    if (!walletExportPath) {
      throw new Error('LocalWalletExportSigner requires a wallet export file path');
    }
    this.walletExportPath = walletExportPath;
  }

  private async ensureLoaded(): Promise<{ address: string; signer: AccountSigner }> {
    if (this.cachedAddress && this.cachedSigner) {
      return { address: this.cachedAddress, signer: this.cachedSigner };
    }

    const rawJson = await readFile(this.walletExportPath, 'utf8');
    const walletExport = parseWallet(rawJson);
    const signer = buildAccountSigner(walletExport);

    this.cachedAddress = walletExport.value.address;
    this.cachedSigner = signer;

    return { address: this.cachedAddress, signer: this.cachedSigner };
  }

  async getAccountAddress(): Promise<string> {
    const { address } = await this.ensureLoaded();
    return address;
  }

  async signContractUpdate(
    tx: UnsignedContractUpdateTx,
  ): Promise<SignedTransactionEnvelope> {
    const { address, signer } = await this.ensureLoaded();

    if (tx.sender !== address) {
      throw new Error(
        `Signer account (${address}) does not match transaction sender (${tx.sender})`,
      );
    }

    const signable = Transaction.updateContract(
      {
        address: ContractAddress.create(
          tx.contractAddress.index,
          tx.contractAddress.subindex,
        ),
        receiveName: ReceiveName.fromString(tx.receiveName),
        amount: CcdAmount.fromMicroCcd(tx.amountMicroCcd),
        message: Parameter.fromHexString(tx.parameterHex),
      },
      Energy.create(tx.maxContractExecutionEnergy),
    )
      .addMetadata({
        sender: AccountAddress.fromBase58(tx.sender),
        nonce: SequenceNumber.create(tx.nonce),
        expiry: TransactionExpiry.fromEpochSeconds(tx.expiryEpochSeconds),
      })
      .build();

    const finalized = await Transaction.signAndFinalize(signable, signer);
    // `Transaction.serializeBlockItem` emits a BareBlockItem starting with
    // BlockItemKind.AccountTransactionKind (0x00) — without an extra version prefix byte.
    const rawBlockItem = Transaction.serializeBlockItem(finalized);
    const rawBlockItemHex = Buffer.from(rawBlockItem).toString('hex');

    return {
      signaturePayload: {
        sender: tx.sender,
        nonce: tx.nonce.toString(),
        receiveName: tx.receiveName,
        contractAddress: `${tx.contractAddress.index},${tx.contractAddress.subindex}`,
        blockItemByteLength: rawBlockItem.byteLength,
      },
      rawBlockItemHex,
      signerKind: this.kind,
      dryRun: false,
    };
  }
}
