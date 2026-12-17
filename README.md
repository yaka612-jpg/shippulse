# ShipPulse

**1-Traffic-Light Sprint Delivery Guard + Stale Confluence Spec Sync + Rovo Delivery Agent** (100% **Runs on Atlassian** Forge).

Built for **Atlassian Codegeist 2026** (`Apps for Software Teams` + `Best Agents - Rovo/Assignable agents`).

---

## Why ShipPulse?
- **Simple Frontend, Heavy Backend Math:** Engineers see 1 traffic light (`RED` / `YELLOW` / `GREEN`), 3 KPI badges, max 3 short bullet points, and 1 primary fix button.
- **Hidden Dual-Core Quantitative Engine (`src/engine/delivery_math.js`):**
  - **Reverse-Dependency Damped Blocker PageRank:** Pinpoints the exact root blocker ticket stalling downstream sprint work.
  - **2,000-Run Deterministic Monte Carlo Forecast:** Models critical-chain blocker drag and right-skewed story point uncertainty (`Mulberry32` seeded).
  - **Exact 0-1 Dynamic Programming Knapsack Solver:** Recommends which low-priority ticket to defer when mid-sprint scope creep exceeds capacity while protecting active blockers.
  - **BM25 + TF-IDF Cosine Spec Drift Detector:** Flags Confluence specs that drifted out of sync with Jira architecture decisions (e.g. `OAuth2 PKCE` / `5s timeout` vs stale `X-API-Key` / `30s`).
  - **64-Hash MinHash + Jaccard Bug Deduplication:** Detects near-duplicate bug reports automatically.
- **1-Click Remediation & Rovo Agent:**
  - `ShipPulse Delivery Agent` (`rovo:agent` + `rovo:mcp`) inspects sprint pulse, detects spec drift, syncs Confluence specs, and applies the unblock/rebalance plan.

---

## Forge Modules (`manifest.yml`)
- `jira:projectPage` (`ShipPulse Sprint Light`)
- `jira:issuePanel` (`ShipPulse Delivery Guard`)
- `confluence:contentBylineItem` (`ShipPulse Spec Sync`)
- `rovo:agent` (`ShipPulse Delivery Agent`) & `rovo:mcp` (`ShipPulse Engineering MCP`)
- `trigger` (`avi:jira:updated:issue`, `avi:confluence:updated:page`)
- Storage: `@forge/kvs` (Zero external egress · `Runs on Atlassian`)

---

## Run Tests Locally
```bash
npm test
# 18/18 unit tests pass (PageRank, Monte Carlo, 0-1 Knapsack, BM25/TF-IDF, MinHash, Sanitizer)
```
