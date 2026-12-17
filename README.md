# ShipPulse

**1-Traffic-Light Sprint Delivery Guard + Stale Confluence Spec Sync + Rovo Delivery Agent** (100% **Runs on Atlassian** Forge).

Built for **Atlassian Codegeist 2026**:
- **Main Track:** `Apps for Software Teams`
- **Bonus Prize:** `Best Agents - Rovo / Assignable agents`
- **Public Demo Video:** https://youtu.be/ZCp4cBLUT3A
- **Forge App ID:** `ari:cloud:ecosystem::app/f52ea971-dee7-46a2-88ee-499217ea8be3`
- **1-Click Production Install Link (Jira + Confluence):** [Install ShipPulse on Atlassian Cloud](https://developer.atlassian.com/console/install/f52ea971-dee7-46a2-88ee-499217ea8be3?signature=AYABePn0%2Fr5lfZQV8RkfZeWUEFYAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBlTijy%2F3EwsWVvsLwzrNB%2FgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDLNYRnQAbD%2B%2Fx%2B2dMgIBEIA7rjzYxLRwcmCJE6eFL3qOlHuNSqeLeC9viHhV8SBnfeZzc3c7yAdY4Lcce6N5VIQaVOAZtYNTdVojkDcAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgH4hIOGsKIeHTp72TmTiJhzAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMseqT96KXPI7vAPq7AgEQgDt2pVJFTtwbwW%2FnyRLnlKnWERaTiYJLhDvYoqDEn16Y6AGQwiEzRJbIKUngTuCIDlgr8vljDljGm3ao%2BQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAc8G0CFmN%2FFvsXvdJeLigZkAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAztFolamSoQEu3gWb4CARCAO3X3JSMnaMNMmfCsLy%2F4T0xlhsAYkkUa1KixJvKHXfontJsEWZSBJWMF26m0Q%2BZl9VqXpv2KXat4BOE6AgAAAAAMAAAQAAAAAAAAAAAAAAAAAPvs1LyFw8pRQI%2BupuzbCGH%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLGukvcg8rJtJt7ILqc82%2Few4OSE80BNUZaDkpA3nen8aud1TZElgbtX%2BI7PZmuvj3YSyVDAUbyh8e8ODF2lfsqhY4%3D&product=jira&product=confluence)

---

## Why ShipPulse? (Simple Frontend + Heavy Backend Math)
- **Simple Frontend (3-Second Read):** Engineers see 1 traffic light (`RED` / `YELLOW` / `GREEN`), 3 plain-English KPI badges, max 3 short bullet points, and 1 primary fix button—zero bloated charts or formulas.
- **Hidden Dual-Core Quantitative Engine (`src/engine/delivery_math.js`):**
  - **Reverse-DAG Damped Blocker PageRank:** Pinpoints root bottleneck tickets stalling downstream work.
  - **2,000-Run Deterministic Monte Carlo Forecast:** Models critical-chain blocker drag and story-point uncertainty (`Mulberry32` PRNG).
  - **Exact 0-1 Dynamic Programming Knapsack Solver:** Recommends which low-priority ticket to defer during mid-sprint scope creep while protecting active blockers.
  - **BM25 + TF-IDF Cosine Spec Drift Detector:** Flags Confluence specs that drifted behind Jira architecture decisions (e.g., `OAuth2 PKCE` / `5s timeout` vs stale `X-API-Key` / `30s`).
  - **64-Hash MinHash + Jaccard Bug Deduplication:** Detects near-duplicate bug reports automatically.
- **Rovo Delivery Agent + MCP (`rovo:agent` + `rovo:mcp`):** Inspects sprint pulse, detects spec drift, syncs Confluence specs, and applies the unblock/rebalance plan.

---

## Judge Testing Instructions (2 Minutes)
1. Click the **1-Click Production Install Link** above to install **ShipPulse** onto your Jira + Confluence Cloud site (`Runs on Atlassian`, zero personal data stored).
2. Open any Jira Software project → click **`ShipPulse Sprint Light`** in the project navigation → click **`Seed Dev Sprint`** to create 7 linked issues + 1 stale Confluence spec.
3. Inspect the **`RED · AT RISK`** 3-bullet summary, open the linked Confluence page's **`ShipPulse Spec Sync`** byline, and open any seeded Jira issue's **`ShipPulse Delivery Guard`** panel.
4. Click **`Fix All: Sync Spec & Balance Sprint`** (or ask **`@ShipPulse Delivery Agent`** in Rovo) to sync Confluence, defer the Knapsack swap candidate, triage the duplicate bug, and flip the sprint to **`GREEN · READY TO SHIP`**.

---

## Live Screenshots
![Sprint Traffic Light RED](docs/screenshots/01_sprint_traffic_light_red.png)
![Confluence Spec Drift Byline](docs/screenshots/02_confluence_spec_drift_byline.png)
![Jira Issue Guard Panel](docs/screenshots/03_jira_issue_guard_panel.png)
![Sprint Ready GREEN](docs/screenshots/04_sprint_ready_green.png)
![Forge Runs on Atlassian Install](docs/screenshots/05_forge_roa_install.png)

---

## Run Tests Locally
```bash
npm test
# 18/18 unit tests pass (PageRank, Monte Carlo, 0-1 Knapsack, BM25/TF-IDF, MinHash, Sanitizer)
```
