# VeilPaste Trusted Agent — Concordium Trusted Agents Hackathon

**Encode Club × Concordium "Trusted Agents Hackathon"** — submission deadline **2026-12-09 23:59 UTC**
Status: **Complete on Concordium Testnet** — Agent Card generated and hosted, registered on the CIS-8004 Agent Registry (`token_id 1627`), and verified through Concordium's official Agent Registry service (`match: true`, `badge_valid: true`).

---

## 1. What this project is

**VeilPaste** is a working privacy layer for AI services: you paste text that contains personal data, and the AI never sees the original values.

1. **Mask inside a TEE** — Personal data (names, email addresses, phone numbers, etc.) in the pasted text is detected and replaced with tokens. The masking runs inside a Trusted Execution Environment (Terminal 3 network), and the token ↔ original mapping table is sealed inside the enclave — it never leaves the TEE.
2. **AI processes only masked text** — The (external) LLM receives and processes only the tokenised text.
3. **Restore inside the TEE** — The AI's output is passed back into the enclave, where the tokens are replaced with the original values before anything is shown to the user.

Live demo: <https://craft.mindaxis.me/veilpaste/> · Demo video: <https://www.youtube.com/watch?v=ANAZTbFHR5g>

**For this hackathon, the VeilPaste agent was made accountable with Concordium.** The agent was registered on Concordium's **CIS-8004 Agent Registry** (testnet) and carries a **Verified by Concordium** badge, so any counterparty can verify — with a single HTTP call, no blockchain tooling — who operates the agent, that its declared Agent Card has not been tampered with, and that the registration is still active.

---

## 2. On-chain registration (facts, Concordium Testnet)

| Item | Value |
| --- | --- |
| Network | Concordium Testnet (`ccd:4221332d34e1694168c2a0c0b3fd0f27`) |
| CIS-8004 registry contract | `<12802,0>` |
| Agent Card (hosted, exact bytes) | <https://craft.mindaxis.me/agent-card/agent-card.json> |
| Agent Card SHA-256 | `53c4ad9ee81c4349988815ca7fcb2da2e8631faf3808d9655c7eac2e39c442e6` (2,441 bytes) |
| `token_id` | **1627** |
| Concordium Badge (`token_address`) | **JyP9Vc2W6ksNXYvrWWFFg** |
| Badge verification URL | <https://agent-registry-mcp.concordium.com/v1/badge-check/JyP9Vc2W6ksNXYvrWWFFg> |
| Owner / agent account (testnet) | `34osA6yCUSBACYc2kE1Th3xSrTVVxA9TF76Y9S1gQ37U43Hm7H` |
| `CIS-8004.register` Tx | `d695e1c9d834966658df72c7075763ac203365e711a7b9a85357024177740d8f` (finalized, success) |
| `CIS-8004.setAgentURI` Tx | `8cfa2fc8671b81e5bac72820693a9caefb0da8e08d636cc62da6945c13ad6bb2` (finalized, success) |
| Verification result | `verify-agent-card` → **match: true** · `check-badge` → **badge_valid: true, issues: []**, status **Active** |

The registered Agent Card (name: "MindAxis Trusted Agent Demo", provider: MindAxis Craft) is the combined ERC-8004 + A2A v1.0 card in [`public/agent-card.json`](./public/agent-card.json) — byte-identical to the hosted card above.

---

## 3. Architecture

```text
┌──────────────────────────── User ────────────────────────────┐
│  paste text with PII                                          │
└──────────────┬───────────────────────────────┬───────────────┘
               │                               ▲ restored text
               ▼                               │
┌──────────────────── VeilPaste service ───────┴───────────────┐
│  Web app (craft.mindaxis.me/veilpaste)                        │
│  TEE contract (Terminal 3): detect PII → mask to tokens,      │
│  mapping table sealed in enclave → restore tokens on output   │
└──────────────┬───────────────────────────────────────────────┘
               │ masked text only
               ▼
        External LLM (sees tokens, never originals)

┌──────────────────── This repository ─────────────────────────┐
│  TypeScript pipeline that anchors the agent on Concordium:    │
│  01 build Agent Card (ERC-8004 + A2A, badge extension)        │
│     → canonical SHA-256 (metadata_hash)                       │
│  02 host the exact card bytes at a public HTTPS URL           │
│  03 register on CIS-8004 (hosted MCP builds the payload;      │
│     a pluggable WalletSigner signs; wallet-proxy REST submits)│
│  04 verify via the hosted registry service                    │
│     (verify-agent-card / check-badge)                         │
└───────────────────────────────────────────────────────────────┘
```

```text
project/
├── README.md              # This file
├── TECH-NOTES.md          # Measured testnet / MCP / SDK notes (incl. Mock IP & faucet steps)
├── .env.example           # Environment variable template (no secrets)
├── package.json           # Node.js / TypeScript scripts and dependencies
├── public/
│   └── agent-card.json    # The registered Agent Card (exact hosted bytes)
└── src/
    ├── index.ts           # End-to-end 4-step pipeline runner
    ├── config.ts          # Typed environment configuration loader
    ├── mcp/client.ts      # Concordium Agent Registry MCP (JSON-RPC 2.0) & REST client
    ├── network/
    │   └── wallet-proxy.ts        # wallet-proxy REST client (nonce/balance/submit/status)
    ├── signers/
    │   └── local-wallet-export.ts # WalletSigner implementation (Concordium wallet export)
    ├── types/             # Agent Card / CIS-8004 / signer types
    └── flow/
        ├── 01-build-card.ts   # Step 1: Agent Card generation & SHA-256
        ├── 02-host-card.ts    # Step 2: exact-bytes card hosting
        ├── 03-register.ts     # Step 3: CIS-8004 register + setAgentURI
        └── 04-verify.ts       # Step 4: verify-agent-card / check-badge
```

Secrets (identity object, wallet export) are **not** in this repository; they are kept outside it, git-ignored, and were never printed or committed.

---

## 4. Reproduce it

### Prerequisites

- Node.js >= 20 (tested on Node v24) and npm
- For the live steps: a Concordium Testnet identity and account (Mock IP — no real identity check on testnet) and testnet CCD from the faucet. Step-by-step: [`TECH-NOTES.md`](./TECH-NOTES.md).

### Build & dry-run

```bash
npm install
cp .env.example .env   # adjust values; no secrets are committed
npm run typecheck
npm run demo:dry-run   # full 4-step pipeline without broadcasting anything
```

### Verify the live registration (no setup needed)

```bash
# Badge check — status, owner, hash match (all public, read-only)
curl -s "https://agent-registry-mcp.concordium.com/v1/badge-check/JyP9Vc2W6ksNXYvrWWFFg"

# Hosted card vs on-chain metadata hash
curl -s "https://agent-registry-mcp.concordium.com/v1/verify-agent-card/JyP9Vc2W6ksNXYvrWWFFg?network=testnet&fetch=true"

# The hosted card itself, and its digest
curl -s https://craft.mindaxis.me/agent-card/agent-card.json | sha256sum
# → 53c4ad9ee81c4349988815ca7fcb2da2e8631faf3808d9655c7eac2e39c442e6
```

### Live flow (already executed for this submission)

1. Issued a testnet identity via the Mock IP and deployed the credential on-chain; received 20,000 CCD from the `testnetGTUDrop` faucet.
2. Generated the Agent Card with the hosted MCP `build_agent_card`, hosted the exact bytes, then registered with `CIS-8004.register` (payload built by the MCP `build_register` tool, signed locally, submitted via wallet-proxy REST) → `token_id 1627` minted.
3. Regenerated the card with the minted `token_id`, re-hosted it, and anchored the new SHA-256 on-chain with `CIS-8004.setAgentURI`.
4. Verified with the registry service: card ↔ chain **match: true**, badge **valid**, status **Active**.

Full transaction hashes and measured endpoints are recorded in [`../BUILD-STATUS.md`](../BUILD-STATUS.md) and [`TECH-NOTES.md`](./TECH-NOTES.md).

---

## 5. Path to production

- **Mainnet identity** — Replace the testnet Mock IP identity with a real Concordium identity (for a business deployment, a Company Identity issued via Global FinReg with LEI verification), and register the production agent on the mainnet CIS-8004 registry (`<10082,0>`), so the agent is anchored to an accountable legal entity.
- **Mainnet registration of the live service** — Point the production VeilPaste deployment's Agent Card at the mainnet registry; keep the same build → host → register → verify pipeline (only the signer and network configuration change).
- **Production key management** — All signing sits behind the `WalletSigner` interface (`src/types/signer.ts`). Production swaps the wallet-export signer for a Wallet-as-a-Service (e.g. Dfns), a white-label wallet SDK, or cloud HSM/KMS, with hot operator keys separated from cold owner keys (`updateOperator` for routine card updates, cold key retains `revoke` / `transfer`).
- **Cross-chain binding (CIS-8)** — Bind the agent's operational wallets on other chains via the CIS-8 External Key Registry so the same Concordium-backed identity covers agents executing elsewhere.
- **Paid agent services (x402)** — Enable `x402Support` and set `agentWallet` (with proof of control) so the verified agent can charge for masking/restore calls agent-to-agent, with spend limits.
- **Gasless UX** — Use Concordium sponsored transactions so end users never need to hold CCD to interact with the agent's on-chain footprint.
- **Audit trail** — Every Agent Card revision updates `agent_uri` + `metadata_hash` on-chain via `setAgentURI`, giving a tamper-evident history of the agent's declared capabilities.
- **Self-hosted infrastructure** — For production throughput, run a Concordium node, the Agent Registry indexer, and the MCP service locally instead of relying on the hosted endpoints.

---

## 6. References

- Concordium Developer Docs — Agent Registry: <https://docs.concordium.com/en/mainnet/how-to/integrations/agent-registry.html>
- CIS-8004 Standard: <https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/cis-8004.html>
- Hosted MCP Service & OpenAPI: <https://agent-registry-mcp.concordium.com/docs>
- Terminal 3 (TEE network used by VeilPaste): <https://craft.mindaxis.me/veilpaste/>
