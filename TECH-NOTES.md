# Concordium Trusted Agents Hackathon — 技術調査ノート（TECH-NOTES）

調査日：2026-12-02（JST）  
方針：公式ドキュメント・公開 OpenAPI・読み取り専用エンドポイント・npm レジストリのみを参照し、**外部登録・オンチェーン送信・faucet 実行は未実施**。未確認の仕様・挙動はすべて **「未確認」** と明記する。

---

## 1. Concordium ホスト型 MCP サービスとツールの呼び出し方法

### 1.1 エンドポイント一覧（公式確認済み）

Concordium は単一のホスト型 MCP サービス上で `mainnet` / `testnet` / `devnet` の 3 ネットワークを提供している（ネットワーク別に別ホストを立てるのではなく、リクエストの `network` パラメータまたはトークンアドレスから解決する）。

| 用途 | URL | 備考 |
| --- | --- | --- |
| **MCP (JSON-RPC 2.0)** | `POST https://agent-registry-mcp.concordium.com/mcp` | `initialize` / `tools/list` / `tools/call`（ステートレス、秘密鍵は保持しない） |
| **REST: ヘルスチェック** | `GET https://agent-registry-mcp.concordium.com/healthz` | 疎通確認済み：`{"ok":true,"version":"0.1.0"}` |
| **REST: OpenAPI 3 定義** | `GET https://agent-registry-mcp.concordium.com/openapi.json` | 取得確認済み（OpenAPI 3.0.3） |
| **REST: Swagger UI** | `GET https://agent-registry-mcp.concordium.com/docs` | ブラウザから REST 操作を試行可能 |
| **REST: カード検証** | `GET https://agent-registry-mcp.concordium.com/v1/verify-agent-card/{token_address}` | `?network=testnet&fetch=true\|false`（疎通確認済み） |
| **REST: バッジ総合検証** | `GET https://agent-registry-mcp.concordium.com/v1/check-badge/{badge_or_account}` | 永続エイリアス `/v1/badge-check/{id}`（疎通確認済み） |
| **REST: バッジ JSON 取得** | `GET https://agent-registry-mcp.concordium.com/v1/get-badge-JSON/{token_address}` | 既存カードへ貼り付ける A2A 拡張・ERC-8004 `registrations` を取得 |
| **REST: URI 更新ペイロード生成** | `GET https://agent-registry-mcp.concordium.com/v1/build-set-agent-uri/{token_address}` | クエリ：`metadata_hash_hex`, `agent_uri`, `sender`, `network` |
| **Indexer REST API** | `https://agent-registry-indexer.concordium.com/` | 疎通確認済み：`/status`, `/agents`, `/agents/:id`, `/events/recent`, `/cis8/keys` |

> **ローカル実行（Docker）**：公開エンドポイントの IP レート制限を回避したい場合やカスタム設定時は `concordium/agent-registry-mcp:latest` をローカル起動できる（環境変数：`MCP_NETWORK`, `MCP_GRPC_ENDPOINT`, `MCP_INDEXER_URL`, `MCP_CIS8004_CONTRACT`, `MCP_CIS8_CONTRACT`、既定ポート `3000`、エンドポイント `http://localhost:3000/mcp`）。

### 1.2 MCP JSON-RPC 2.0 呼び出し形式

公式 OpenAPI（`/openapi.json`）および MCP 仕様に基づく呼び出し方法：

```bash
# 1. 初期化（200 OK 疎通確認済み: protocolVersion="2024-11-05", serverInfo.name="concordium-agent-registry-mcp"）
curl -X POST https://agent-registry-mcp.concordium.com/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "initialize",
    "params": {
      "protocolVersion": "2024-11-05",
      "capabilities": {},
      "clientInfo": { "name": "concordium-demo", "version": "0.1.0" }
    }
  }'

# 2. ツール一覧・正確な JSON Schema の取得（40ツールを公開）
curl -X POST https://agent-registry-mcp.concordium.com/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'

# 3. ツール呼び出し（例: tools/call）
curl -X POST https://agent-registry-mcp.concordium.com/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{
    "jsonrpc": "2.0",
    "id": 3,
    "method": "tools/call",
    "params": {
      "name": "<TOOL_NAME>",
      "arguments": { }
    }
  }'
```

> **環境からの疎通メモ**：本調査環境（サンドボックス egress proxy 経由）では `POST /mcp` の `initialize` は `HTTP 200 OK` で応答を確認できたが、`tools/list` および `tools/call` の `POST /mcp` 呼び出しはタイムアウトした（一方 `GET /healthz`, `GET /openapi.json`, `GET /v1/check-badge/...`, `GET /v1/verify-agent-card/...`, Indexer `GET /status`, `GET /agents` はいずれも即座に `200 OK` で応答）。そのため、`tools/list` 実レスポンス由来の厳密な JSON Schema は **未確認** とし、本番実装着手の最初にローカル環境（または Docker イメージ `concordium/agent-registry-mcp:latest`）から `tools/list` を実行してフィールド名を確定させること。

### 1.3 主要 3 ツールの役割と入出力

公式ドキュメント（`agent-registry.html` / `agent-card.html` / `mcp-service.html`）で確認された仕様：

1. **`build_agent_card`**（Utilities）
   - **役割**：新規エージェント向けに ERC-8004 + A2A v1.0 結合形式の Agent Card JSON と、その正規バイト列の SHA-256 ハッシュを生成する（Concordium 固有の `capabilities.extensions` バッジ領域や `registrations` も自動注入）。
   - **入力（公式ドキュメント記載）**：`name`, `description`, `skills`, Concordium オーナーアカウント、ホスト先 URL（任意で既存 `token_id`、`network`）。※厳密な JSON Schema 上のキー名・必須/任意区分は `tools/list` 未取得のため **未確認**。
   - **出力**：正規 Agent Card JSON と SHA-256 ハッシュ（`metadata_hash_hex` 相当）。※厳密な戻り値プロパティ名は **未確認**。
   - **注意点**：ホストする際は返却されたバイト列を **1 バイトも再フォーマットせずそのまま配信** する（JSON の整形・改行変更で SHA-256 が不一致になる）。

2. **`build_register`**（Transaction builders — CIS-8004）
   - **役割**：CIS-8004 コントラクトの `register` エントリポイント呼び出し用パラメータを生成する。秘密鍵は一切受け取らず、署名可能なペイロードを返す。
   - **入力（公式ドキュメント記載）**：`agent_uri`, `metadata_hash_hex`, Concordium 送信者アカウント（`sender` 相当）、任意で `external_reference`（CIS-8 連携時）、初期 `metadata` key-value、対象 `network`。※厳密な引数キー名は `tools/list` 未取得のため **未確認**。
   - **出力（公式ドキュメント記載）**：全 builder ツール共通で `{ hex, schema_json }` を返す。`hex` がワイヤエンコード済みコントラクトパラメータ（`Parameter.fromHexString(...)` で SDK へ渡せるバイト列）。※レスポンスに `contractAddress` / `receiveName` / `maxContractExecutionEnergy` 等の補助メタデータが含まれるかは **未確認**。

3. **`verify_agent_card`**（Utilities / REST ツインあり）
   - **役割**：オンチェーン（CIS-8004）から `agent_uri` と `metadata_hash` を読み出し、`agent_uri` を HTTP 取得してレスポンス生バイト列の SHA-256 を計算・突合する。
   - **MCP 呼び出し**：`token_id`（＋`network`）を指定（OpenAPI 記載：`MCP twin: verify_agent_card (keyed by token_id; this door accepts the badge)`）。※MCP 側の厳密な引数スキーマは **未確認**。
   - **REST 呼び出し（疎通確認済み）**：
     ```bash
     curl -s "https://agent-registry-mcp.concordium.com/v1/verify-agent-card/<BASE58_TOKEN_ADDRESS>?fetch=true"
     ```
     実測レスポンス例（`?fetch=false` 実行時）：
     ```json
     {
       "network": "testnet",
       "token_id": "0",
       "on_chain_uri": "https://tippingservice.co.uk/agents/quiet_ledger_63/.well-known/agent-card.json",
       "on_chain_hash_hex": "e1299b4e1de23375342f4d2de6d19858d5d02217b4a87a526aa06deb539fc1fc",
       "match": null
     }
     ```
     `match` は両方一致で `true`、不一致で `false`、未設定・未取得（`fetch=false` 等）で `null`。
   - **推奨併用エンドポイント**：`GET /v1/check-badge/{badge_or_account}`（MCP `check_badge`）は、オンチェーン存在・`Active` 状態・URL 取得・SHA-256 一致・A2A バッジ拡張の妥当性まで一括検証し、`badge_valid: boolean`, `checks`, `issues` を返す（疎通確認済み）。

### 公式ドキュメント URL
- MCP サービス仕様：<https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/mcp-service.html>
- Agent Registry 利用ガイド：<https://docs.concordium.com/en/mainnet/how-to/integrations/agent-registry.html>
- Agent Card 仕様：<https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/agent-card.html>
- Verified by Concordium バッジ仕様：<https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/concordium-badge.html>
- OpenAPI 3 JSON：<https://agent-registry-mcp.concordium.com/openapi.json>

---

## 2. CIS-8004 Agent Registry 仕様

### 2.1 概要と標準互換性

- **CIS-8004** は AI エージェントを **CIS-2 非代替性トークン（NFT）** としてミントする Concordium のオンチェーン・レジストリ標準（コントラクトは `CIS-0`, `CIS-2`, `CIS-8004` を広告）。
- **ERC-8004（Trustless Agents）** および **A2A v1.0 Agent Card** と互換性を持つ単一の結合 JSON ドキュメントを採用している。
- クロスチェーン鍵バインディングには補完標準 **CIS-8（External Key Registry）** を用いる。

### 2.2 公式コントラクトアドレスと CAIP 識別子

| 項目 | Mainnet | Testnet | 確認ソース |
| --- | --- | --- | --- |
| **CAIP-2 Network ID** | `ccd:9dd9ca4d19e9393877d2c44b70f89acb` | `ccd:4221332d34e1694168c2a0c0b3fd0f27` | `caip-identifiers.html` |
| **CIS-8004 Contract** | `<10082,0>` (`...:10082.0`) | `<12802,0>` (`...:12802.0`) | Mainnet: `cis-8004.html` / Testnet: `/v1/check-badge` 実測 |
| **CIS-8 Contract** | `<10081,0>` (`...:10081.0`) | `<12801,0>` (`...:12801.0`) | Mainnet: `concordium-badge.html` / Testnet: `/v1/check-badge` 実測 |
| **Badge Short Form** | `Base58Check(0x02 \|\| ULEB128(index) \|\| ULEB128(subindex) \|\| LE_u64(token_id))` | 同左 | `concordium-badge.html` |
| **Badge Canonical (CAIP-19)** | `ccd:<genesis32>/cis-2:<short_form>` | 同左 | `concordium-badge.html` |

> **注意（実測メモ）**：Testnet の `/v1/check-badge` が返却した `expected.contracts` ではジェネシスハッシュ 64 桁表記（`ccd:4221332d34e1694168c2a0c0b3fd0f273809612cb13d000d5c2e00e85f50f796:12802.0`）になっており、`tokenAddress_format` は 32 桁表記（`ccd:4221332d34e1694168c2a0c0b3fd0f27/cis-2:<base58>`）だった。`build_agent_card` / `get_badge_json` が生成する値をそのまま採用するのが最も安全。

### 2.3 オンチェーン状態（Agent Record）

| フィールド | 型 | 説明 |
| --- | --- | --- |
| `token_id` | `u64` | 登録時に連番付与（不変） |
| `owner` | `AccountAddress` | 現在エージェント NFT を所有する Concordium アカウント |
| `agent_uri` | `string` (optional) | Agent Card JSON の公開 URL |
| `metadata_hash` | `bytes32` (optional) | `agent_uri` で配信される Agent Card バイト列の SHA-256 ハッシュ |
| `external_reference` | `ExternalReference` (optional) | CIS-8 外部鍵バインディング参照（Ethereum / Solana / Cosmos / Fetch.ai 等） |
| `metadata` | `map<string, bytes>` | 任意の K/V ストア。予約キー `agentWallet` に決済用ウォレットを格納 |
| `status` | `Active \| Revoked` | 登録ステータス。`Revoked` でも参照可能だが非アクティブ扱い |

### 2.4 コントラクト主要エントリポイント

- `register`：新規エージェント NFT を呼び出し元へミント（任意で `agent_uri`, `metadata_hash_hex`, `external_reference`, 初期 `metadata`）。
- `setAgentURI`：既存エージェントの `agent_uri` / `metadata_hash` を更新（所有者または承認済みオペレータ）。
- `setMetadata`：オンチェーン K/V メタデータを設定。
- `setAgentWallet`：予約キー `agentWallet` を設定（鍵制御証明が必要）。
- `revoke`：エージェントを `Revoked` 化（所有者またはオペレータ）。
- `transfer`：CIS-2 NFT 転送（転送時に `agentWallet` は自動クリア）。
- `updateOperator`：管理用オペレータの付与・剥奪。

※CIS-8004 コントラクトの `receiveName` プレフィックス文字列（例：`<contract_name>.register` の `<contract_name>` 部分）およびテストネットのコントラクトモジュールハッシュは **未確認**（`contract_info` またはノードの `getInstanceInfo` で登録直前に確認する）。

### 2.5 Agent Card 結合形式（ERC-8004 + A2A v1.0）

- ERC-8004 側：`type`（固定値 `https://eips.ethereum.org/EIPS/eip-8004#registration-v1`）, `image`, `services`, `x402Support`, `active`, `registrations`（`[{ agentId, agentRegistry }]`）
- A2A v1.0 側：`name`（最大 128 文字）, `description`（最大 2048 文字）, `version`, `provider`, `supportedInterfaces`, `capabilities`（`extensions` 配列内に URI `https://docs.concordium.com/a2a-extensions/concordium-badge/v1` のバッジ拡張を配置）, `defaultInputModes`, `defaultOutputModes`, `skills`, `documentationUrl`

### 公式ドキュメント URL
- CIS-8004 仕様：<https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/cis-8004.html>
- CIS-8 仕様：<https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/cis-8.html>
- CAIP 識別子定義：<https://docs.concordium.com/en/mainnet/technical-reference/caip-identifiers.html>
- Agent Card 仕様：<https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/agent-card.html>

---

## 3. `concordium-node-sdk-js` の現行バージョンと署名フローの要点

### 3.1 パッケージと現行バージョン（npm レジストリ確認済み）

| パッケージ | 現行最新バージョン | 最終公開日（UTC） | 位置づけ |
| --- | --- | --- | --- |
| **`@concordium/web-sdk`** | **`12.1.0`**（alpha: `13.0.0-alpha.3`） | `2026-11-25` | **推奨・現行統合 SDK**。ブラウザと Node.js（`@concordium/web-sdk/nodejs`）両対応。Node `>=16`、ESM |
| `@concordium/node-sdk` | `9.5.3` | `2023-10-20` | 旧パッケージ。`concordium-node-sdk-js` リポジトリ上で `@concordium/web-sdk` へ統合済み |

- リポジトリ：<https://github.com/Concordium/concordium-node-sdk-js>
- 主なバンドル依存：`@grpc/grpc-js` (`^1.14.0`), `@concordium/rust-bindings` (`^4.1.0`), `@scure/bip39`, `@noble/ed25519`, `bs58check`
- 公開 Testnet gRPC v2 エンドポイント：`grpc.testnet.concordium.com:20000`（TLS 有効）

### 3.2 トランザクション署名・送信フローの要点（`@concordium/web-sdk@12.1.0` 実物エクスポート確認済み）

公式ドキュメント（`wallet-sdk-account-transaction.html` 等）および実際に導入した `@concordium/web-sdk@12.1.0` のエクスポート確認に基づく標準フロー：

1. **gRPC クライアント初期化**
   - Node.js 環境では `@concordium/web-sdk/nodejs` から `ConcordiumGRPCNodeClient` と `credentials` の両方を直接インポートできる（`@grpc/grpc-js` の個別インポート不要）。
   - 接続先：`new ConcordiumGRPCNodeClient('grpc.testnet.concordium.com', 20000, credentials.createSsl())`
2. **Account Nonce と Expiry の取得**
   - `const { nonce } = await client.getNextAccountNonce(sender)` で次のシーケンス番号を取得。
   - 全トランザクションに有効期限 `expiry = TransactionExpiry.fromDate(new Date(Date.now() + 5 * 60 * 1000))` が必須。
3. **スマートコントラクト更新トランザクション（`UpdateContract`）構築**
   - `build_register`（MCP）から返されたワイヤパラメータ `hex` を `Parameter.fromHexString(hex)` としてセット。
   - 対象コントラクトアドレス（Testnet CIS-8004: `ContractAddress.create(12802n, 0n)`）、`receiveName`、`amount: CcdAmount.fromMicroCcd(0n)`、`maxContractExecutionEnergy` を指定。
   - **`@concordium/web-sdk@12.1.0` 確認済み Fluent API**：`Transaction.updateContract(payload).addMetadata(header).build()` → `Transaction.signAndFinalize(tx, signer)` → `client.sendTransaction(signedTx)`（加えて従来互換 API `signTransaction` / `client.sendAccountTransaction`、およびスポンサー署名 API `Transaction.sponsor` / `Transaction.addSponsorSignature` も v12.1.0 に同梱確認済み）。
4. **Signer 構築と署名**
   - ウォレットエクスポート JSON から生成する場合：`parseWallet(json)` → `buildAccountSigner(walletExport)`
   - HD ウォレットの単一秘密鍵から生成する場合：`buildBasicAccountSigner(signingKeyHex)`
   - **重要**：本プロジェクトでは署名ロジックを `src/types/signer.ts` の `WalletSigner` インターフェースへ抽象化し、アプリコード内に秘密鍵・シードを直接保持しない構成とする。
5. **送信とファイナリティ待機**
   - `client.sendTransaction(signedTx)` で送信して `transactionHash` を取得し、`client.waitForTransactionFinalization(transactionHash)` で確定結果（ミントされた `token_id` を含むイベント）を確認。Concordium は明示的ファイナリティ（数秒で確定）を持つ。
6. **補足（Sponsored Transactions / Gasless）**
   - `@concordium/web-sdk@12.1.0` 側には `Transaction.sponsor` / `Transaction.addSponsorSignature` が実装済み。OpenAPI 定義（`/openapi.json`）では `setAgentURI` について *"The owner's wallet signs and submits (gasless via the sponsor service)."* との記載があるが、テストネット向け公式スポンサーサービスの URL・API 仕様は **未確認**。

### 公式ドキュメント URL
- Wallet SDK 概要：<https://docs.concordium.com/en/mainnet/how-to/integrations/wallet-sdk/wallet-sdk.html>
- トランザクション署名・送信：<https://docs.concordium.com/en/mainnet/how-to/integrations/wallet-sdk/wallet-sdk-account-transaction.html>
- SDK リポジトリ：<https://github.com/Concordium/concordium-node-sdk-js>
- gRPC v2 API リファレンス：<https://developer.concordium.software/concordium-grpc-api/#v2%2fconcordium%2fservice.proto>

---

## 4. テストネット ID（Mock IP）発行とアカウント作成手順

### 4.1 ローカル完結可否の評価結果（重要）

**結論：Concordium のテストネットアカウント作成は「完全ローカル・オフライン（外部送信なし）」では完結できない。**

理由：
1. Concordium はプロトコルレベルの ID レイヤーを持つため、アカウントを作成する前に必ず **Identity Provider（IP）から `IdentityObjectV1` の発行を受ける外部通信** が必要（Testnet では Mock IP `https://id-service.testnet.concordium.com/api/v1/identity` へのリクエスト＋リダイレクト取得）。
2. アカウント自体の有効化・オンチェーンアドレス確定には、`grpc.testnet.concordium.com:20000` から `getCryptographicParameters()` を取得し、**`CredentialDeploymentTransaction` をオンチェーンへ送信してファイナライズ** する必要がある。
3. 今回の前提（「外部への登録・送信・オンチェーン登録はまだしないこと」）に従い、本フェーズでは外部 IP リクエスト・オンチェーンデプロイを行わず、`.secrets/testnet-wallet.json` の作成も見送った。

### 4.2 Testnet Mock IP 情報（`/v1/ip_info` 実測確認済み）

`GET https://wallet-proxy.testnet.concordium.com/v1/ip_info` より確認された Testnet IP：

| `ipIdentity` | 名称 | `issuanceStart` | `recoveryStart` |
| --- | --- | --- | --- |
| **`0`** | **`Concordium testnet IP`**（Mock IP） | `https://id-service.testnet.concordium.com/api/v1/identity` | `https://id-service.testnet.concordium.com/api/v1/recover` |
| `3` | `Digital Trust Solutions TestNet` | `https://api.dataspike.io/api/concordium/testnet/identity` | `https://api.dataspike.io/api/concordium/testnet/recovery` |

Testnet の Mock IP（`ipIdentity = 0`）はパスポート等の実本人確認書類なしでテスト用 ID を発行する。

### 4.3 手順 A：Concordium Wallet for Web（最も確実・推奨）

1. Chrome 拡張機能 **Concordium Wallet for Web** をインストール（公式 Downloads ページ：<https://docs.concordium.com/en/mainnet/downloads.html>）。
2. ネットワークを **Testnet** に切り替え、24 語のシードフレーズを作成（ローカル安全保管）。
3. **Request Identity** で **`Concordium testnet IP`**（Mock IP）を選択し、本人確認なしでテストネット ID を取得。
4. 取得した ID から **Account を作成**（オンチェーンの Credential Deployment が実行され、Base58Check アドレスが確定）。
5. 必要に応じて Wallet の **Export Account Key** 機能で `.export` ファイルを書き出し、`~/workspace/concordium-hackathon/.secrets/`（パーミッション `600`、`.gitignore` 対象）に保管して SDK 署名スクリプトから利用する。

### 4.4 手順 B：`@concordium/web-sdk` によるプログラマティック作成フロー

公式 Wallet SDK ガイドに基づくステップ：

1. **シードから HD ウォレット生成**：`ConcordiumHdWallet.fromSeedPhrase(seedPhrase, 'Testnet')`
2. **IP 情報・暗号パラメータ取得**：
   - `GET https://wallet-proxy.testnet.concordium.com/v1/ip_info` から `ipIdentity === 0`（Mock IP）を選択。
   - `client.getCryptographicParameters()` で Testnet ノードからグローバル暗号パラメータを取得。
3. **ID 発行リクエスト生成**：
   - `idCredSec`, `prfKey`, `blindingRandomness` を `ConcordiumHdWallet` から導出。
   - `createIdentityRequestWithKeys({ arsInfos, arThreshold, ipInfo, globalContext, idCredSec, prfKey, blindingRandomness })` を生成。
4. **Mock IP へ送信・`IdentityObjectV1` 取得**：
   - `${issuanceStart}?scope=identity&response_type=code&redirect_uri=<URI>&state={"identityRequest":...}` へリクエスト。
   - リダイレクト先で認証完了後、`redirectUri#code_uri=<STATUS_URL>` から `<STATUS_URL>` を取得し、`status === 'done'` になるまでポーリングして `token.identityObject.value`（`IdentityObjectV1`）を保存。
   - ※Mock IP（`id-service.testnet.concordium.com`）がブラウザ操作なしの完全ヘッドレス HTTP リクエストのみで `code_uri` まで完了できるかは、外部送信未実施のため **未確認**。
5. **アカウント（Credential）デプロイ**：
   - `@concordium/web-sdk@12.1.0` では `createCredentialPayloadNoSeed`（または `createCredentialDeploymentPayload`）でペイロードを構築（※旧ドキュメント記載の `createCredentialTransactionNoSeed` は v12.1.0 には存在しないことを確認済み）。
   - `signCredentialTransaction(...)` で署名。
   - `client.sendCredentialDeploymentTransaction(...)`（`ConcordiumGRPCNodeClient` メソッド）で Testnet ノードへ送信・ファイナライズすると、オンチェーンアカウントが生成される。

### 公式ドキュメント URL
- IP 一覧取得：<https://docs.concordium.com/en/mainnet/how-to/integrations/wallet-sdk/wallet-sdk-identity-provider.html>
- ID 作成：<https://docs.concordium.com/en/mainnet/how-to/integrations/wallet-sdk/wallet-sdk-identity-creation.html>
- アカウント作成（Credential Deployment）：<https://docs.concordium.com/en/mainnet/how-to/integrations/wallet-sdk/wallet-sdk-credential-deployment.html>
- ウォレット・CLI ダウンロード：<https://docs.concordium.com/en/mainnet/downloads.html>

---

## 5. Testnet Faucet（`testnetGTUDrop`）の使い方

公式ドキュメント（`exchange-onboarding.html`）確認済み：

```bash
curl -X PUT https://wallet-proxy.testnet.concordium.com/v0/testnetGTUDrop/<YOUR_TESTNET_ACCOUNT_ADDRESS>
```

- **HTTP メソッド**：`PUT`
- **エンドポイント**：`https://wallet-proxy.testnet.concordium.com/v0/testnetGTUDrop/{account_address}`
- **回数制限（公式記載）**：1 アカウントにつき 1 回（*"You can request one CCD drop per account."*）。
- **ウォレット UI からの実行**：Concordium Wallet for Web の Testnet 画面からも同等の Faucet ボタンで受領可能。
- **未確認事項**：1 回のドロップで付与される正確な Testnet CCD 数量、およびレスポンス JSON 形式は未実行のため **未確認**。

### 公式ドキュメント URL
- Testnet 開始・Faucet 実行例：<https://docs.concordium.com/en/mainnet/how-to/integrations/exchange-onboarding.html>

---

## 6. 未確認事項サマリー（フェーズ1・2実測結果反映済み）

| # | 項目 | 状態・実測メモ |
| --- | --- | --- |
| 1 | `build_agent_card` / `build_register` / `verify_agent_card` / `check_badge` の MCP `tools/list` 厳密 JSON Schema | **確認済み（2026-12-02）**。本 VM から `POST https://agent-registry-mcp.concordium.com/mcp` の `tools/list` および `tools/call`（`build_agent_card`, `build_register`, `build_set_agent_uri`, `contract_info`）がいずれも `200 OK` で応答。`build_agent_card` は `{ network, agent_card_json, metadata_hash_hex, token_address, agent_uri, owner_account, notes }`、`build_register` / `build_set_agent_uri` は `{ network, contract_address, receive_name, parameter_json, parameter_hex, suggested_energy, sender }` を返す。 |
| 2 | Testnet CIS-8004 `<12802,0>` の正確な `receiveName` プレフィックスおよびモジュールハッシュ | **確認済み（2026-12-02）**。`contract_info` および `build_register` / `build_set_agent_uri` より、`receive_name` は **`CIS-8004.register`** / **`CIS-8004.setAgentURI`**、CIS-8004 モジュールハッシュは `0e57473715d1c2a364fa626b8783688db32b7fac9d0e2fc97043da91e1a7d3eb`（CIS-8 は `3236c12fade1b559935906df2e0e43a372234eac5d40599d6e6cb12cdd6b9afd`）。`UpdateContract` も `Transaction.serializeBlockItem`（先頭バージョンバイトなしの `BareBlockItem`）を `wallet-proxy.testnet.concordium.com` の `PUT /v0/submitRawTransaction/` へ送り、`GET /v0/submissionStatus/{txHash}` でファイナライズおよび `trace[].events` からの `token_id` 抽出まで gRPC ポート 20000 なしで完結確認済み。 |
| 3 | Mock IP（`id-service.testnet.concordium.com`）の完全ヘッドレス CLI 自動化可否 | **確認済み（2026-12-02）**。CAPTCHA・モバイルアプリ不要で、`id-verifier.testnet.concordium.com/api/submit` へのダミー属性 POST → `#code_uri=` ポーリングで `IdentityObjectV1` 取得まで完全自動完了。アカウントデプロイは `serializeCredentialDeploymentTransactionForSubmission` の先頭バージョンバイト（`0x00`）を除いた `BareBlockItem`（`0x01...`）を `PUT https://wallet-proxy.testnet.concordium.com/v0/submitRawTransaction/` へ送信してファイナライズ確認済み（サンドボックス環境でポート 20000 の gRPC がタイムアウトする場合でも HTTPS 443 の wallet-proxy 経由で完結可能）。 |
| 4 | `testnetGTUDrop` の正確な付与 CCD 量とレスポンス JSON | **確認済み（2026-12-02）**。レスポンスは `{"submissionId":"<txHash>"}`、付与量は **20,000 CCD**（`20000000000 microCCD`）。 |
| 5 | Testnet スポンサードトランザクション（gasless sponsor service）の公式エンドポイント仕様 | **未確認**（OpenAPI 説明文に言及はあるが公式 URL・API 仕様は未確認）。 |
