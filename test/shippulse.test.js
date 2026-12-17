import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adfToPlainText,
  extractConfluencePageId,
  extractStoryPoints,
  stripConfluenceHtml,
  textToAdf,
  validateJiraIssueKey,
  validateJiraProjectKey,
} from '../src/lib/sanitize.js';
import {
  computeBlockerPageRank,
  detectMinHashDuplicates,
  detectSpecSemanticDrift,
  evaluateSprintPulse,
  runMonteCarloSprintForecast,
  solveKnapsackScopeSwap,
} from '../src/engine/delivery_math.js';

function makeCohortFixtures(remediated = false) {
  const tickets = [
    {
      key: 'TD-1',
      summary: 'Retry burst triggers 504 gateway timeout in checkout webhook',
      description: '[pts:3] Checkout webhook throws 504 gateway timeout during merchant retry burst.',
      issueType: 'Bug',
      priority: 'High',
      status: 'To Do',
      points: 3,
      labels: ['shippulse-sprint'],
      specPageIds: ['1001'],
    },
    {
      key: 'TD-2',
      summary: 'Auth Token Introspection Schema & Redis Session Store',
      description: '[pts:5] Core prerequisite: Redis session store and OAuth2 token introspection schema.',
      issueType: 'Task',
      priority: 'Highest',
      status: 'To Do',
      points: 5,
      labels: remediated ? ['shippulse-sprint', 'shippulse-unblocked'] : ['shippulse-sprint'],
      specPageIds: ['1001'],
    },
    {
      key: 'TD-3',
      summary: 'Migrate Checkout Gateway Auth to OAuth2 PKCE (5s timeout)',
      description: '[pts:5] Replace static X-API-Key with OAuth2 PKCE and tighten webhook timeout from 30s to 5s.',
      latestComment: 'Decision: replace static X-API-Key and 30s timeout with OAuth2 PKCE and 5s timeout.',
      issueType: 'Story',
      priority: 'High',
      status: 'To Do',
      points: 5,
      labels: ['shippulse-sprint'],
      specPageIds: ['1001'],
    },
    {
      key: 'TD-4',
      summary: 'Checkout Token Refresh Middleware',
      description: '[pts:3] Implement automatic OAuth2 token refresh middleware.',
      issueType: 'Story',
      priority: 'Medium',
      status: 'To Do',
      points: 3,
      labels: ['shippulse-sprint'],
      specPageIds: ['1001'],
    },
    {
      key: 'TD-5',
      summary: 'Legacy Admin CSV Export Dark-Mode Polish',
      description: '[pts:5] Low-priority UI polish on legacy CSV export page.',
      issueType: 'Task',
      priority: 'Low',
      status: 'To Do',
      points: 5,
      labels: remediated ? ['shippulse-sprint', 'shippulse-deferred'] : ['shippulse-sprint', 'deferrable-polish'],
      specPageIds: [],
    },
    {
      key: 'TD-6',
      summary: '[Mid-Sprint Urgent] Merchant OAuth2 Scope Enforcement',
      description: '[pts:5] Urgent mid-sprint scope addition for merchant OAuth2 scope checks.',
      issueType: 'Story',
      priority: 'High',
      status: 'To Do',
      points: 5,
      labels: ['shippulse-sprint', 'scope-creep-urgent'],
      specPageIds: [],
    },
    {
      key: 'TD-7',
      summary: 'Checkout webhook 504 gateway timeout during retry burst',
      description: '[pts:2] Retry burst causes 504 gateway timeout on checkout webhook endpoints.',
      issueType: 'Bug',
      priority: 'Medium',
      status: 'To Do',
      points: 2,
      labels: remediated ? ['shippulse-sprint', 'shippulse-duplicate-triaged'] : ['shippulse-sprint'],
      specPageIds: [],
    },
  ];
  const edges = [
    { blocker: 'TD-2', blocked: 'TD-3' },
    { blocker: 'TD-2', blocked: 'TD-4' },
    { blocker: 'TD-2', blocked: 'TD-6' },
  ];
  const staleSpec = 'Service Checkout Auth Gateway. All merchant checkout endpoints authenticate via static X-API-Key header. Webhook retry timeout is set to 30s.';
  const syncedSpec = `${staleSpec} [ShipPulse Synced] Latest Jira Architecture Decisions: Auth Protocol OAuth2 PKCE token introspection with Redis session store. Webhook Timeout 5s.`;
  const specPages = [{ id: '1001', title: 'Checkout & Auth Gateway Spec', text: remediated ? syncedSpec : staleSpec }];
  return { tickets, edges, specPages };
}

test('1. sanitize: validateJiraIssueKey accepts valid and rejects invalid', () => {
  assert.equal(validateJiraIssueKey('td-3'), 'TD-3');
  assert.equal(validateJiraIssueKey('PROJ_2-104'), 'PROJ_2-104');
  assert.equal(validateJiraIssueKey('TD-0'), null);
  assert.equal(validateJiraIssueKey('bad key!'), null);
});

test('2. sanitize: validateJiraProjectKey normalizes uppercase and rejects invalid', () => {
  assert.equal(validateJiraProjectKey(' td '), 'TD');
  assert.equal(validateJiraProjectKey('123'), null);
});

test('3. sanitize: extractConfluencePageId parses URLs and raw IDs', () => {
  assert.equal(extractConfluencePageId('2752522'), '2752522');
  assert.equal(extractConfluencePageId('https://one-atlas-nawy.atlassian.net/wiki/spaces/ENGS/pages/99887766/Spec'), '99887766');
  assert.equal(extractConfluencePageId('https://example.com/?pageId=123456'), '123456');
  assert.equal(extractConfluencePageId('not-an-id'), null);
});

test('4. sanitize: extractStoryPoints reads [pts:N], Story Points, and label fallback', () => {
  assert.equal(extractStoryPoints('[pts:8] Build API', []), 8);
  assert.equal(extractStoryPoints('Story Points: 5', []), 5);
  assert.equal(extractStoryPoints('No tag', ['pts-13']), 13);
  assert.equal(extractStoryPoints('No tag', []), 3);
});

test('5. sanitize: adfToPlainText, stripConfluenceHtml, and textToAdf roundtrip cleanly', () => {
  const adf = textToAdf(['Line one', 'Line two']);
  assert.equal(adfToPlainText(adf), 'Line one Line two');
  assert.equal(stripConfluenceHtml('<p>Hello <b>World</b>&nbsp;5s</p>'), 'Hello World 5s');
});

test('6. PageRank: identifies TD-2 as top root blocker with 3 downstream tickets', () => {
  const { tickets, edges } = makeCohortFixtures(false);
  const pr = computeBlockerPageRank(tickets, edges);
  assert.equal(pr.topBlocker.key, 'TD-2');
  assert.equal(pr.topBlocker.blockedCount, 3);
  assert.deepEqual(pr.topBlocker.blockedKeys.sort(), ['TD-3', 'TD-4', 'TD-6']);
});

test('7. PageRank: handles cyclic dependencies safely without infinite loop', () => {
  const tickets = [
    { key: 'A-1', summary: 'A', points: 3 },
    { key: 'A-2', summary: 'B', points: 3 },
  ];
  const edges = [
    { blocker: 'A-1', blocked: 'A-2' },
    { blocker: 'A-2', blocked: 'A-1' },
  ];
  const pr = computeBlockerPageRank(tickets, edges);
  assert.equal(pr.activeBlockerCount, 2);
  assert.ok(pr.topBlocker.pageRank > 0);
});

test('8. PageRank: clears blockers once shippulse-unblocked label is applied', () => {
  const { tickets, edges } = makeCohortFixtures(true);
  const pr = computeBlockerPageRank(tickets, edges);
  assert.equal(pr.topBlocker, null);
  assert.equal(pr.activeBlockerCount, 0);
});

test('9. Monte Carlo: overloaded & blocked sprint produces low on-time probability (< 40%)', () => {
  const { tickets, edges } = makeCohortFixtures(false);
  const mc = runMonteCarloSprintForecast(tickets, edges, 22, 2000, 42);
  assert.equal(mc.activePoints, 28);
  assert.equal(mc.overloadPoints, 6);
  assert.ok(mc.onTimeProbabilityPct < 40, `Expected <40%, got ${mc.onTimeProbabilityPct}%`);
});

test('10. Monte Carlo: is 100% deterministic with fixed seed', () => {
  const { tickets, edges } = makeCohortFixtures(false);
  const r1 = runMonteCarloSprintForecast(tickets, edges, 22, 2000, 42);
  const r2 = runMonteCarloSprintForecast(tickets, edges, 22, 2000, 42);
  assert.deepEqual(r1, r2);
});

test('11. Monte Carlo: balanced & unblocked sprint achieves high on-time probability (>= 80%)', () => {
  const { tickets, edges } = makeCohortFixtures(true);
  const mc = runMonteCarloSprintForecast(tickets, edges, 22, 2000, 42);
  assert.equal(mc.activePoints, 21);
  assert.equal(mc.overloadPoints, 0);
  assert.ok(mc.onTimeProbabilityPct >= 80, `Expected >=80%, got ${mc.onTimeProbabilityPct}%`);
});

test('12. Knapsack: recommends deferring low-priority TD-5 and protects root blocker TD-2', () => {
  const { tickets, edges } = makeCohortFixtures(false);
  const ks = solveKnapsackScopeSwap(tickets, edges, 22);
  assert.equal(ks.needsSwap, true);
  assert.ok(ks.deferCandidates.some((c) => c.key === 'TD-5'));
  assert.ok(!ks.deferCandidates.some((c) => c.key === 'TD-2'));
  assert.ok(ks.projectedPointsAfterSwap <= 23);
});

test('13. Knapsack: returns needsSwap=false when load is within capacity', () => {
  const { tickets, edges } = makeCohortFixtures(true);
  const ks = solveKnapsackScopeSwap(tickets, edges, 22);
  assert.equal(ks.needsSwap, false);
  assert.equal(ks.deferCandidates.length, 0);
});

test('14. Spec Drift: detects OAuth2 PKCE + 5s contradiction against stale X-API-Key + 30s spec', () => {
  const { tickets, specPages } = makeCohortFixtures(false);
  const drift = detectSpecSemanticDrift(specPages[0].text, tickets);
  assert.equal(drift.hasDrift, true);
  assert.ok(drift.driftItems.some((d) => d.issueKey === 'TD-3'));
  assert.ok(drift.cosineSimilarity >= 0 && drift.cosineSimilarity <= 1);
  assert.ok(drift.bm25AlignmentScore >= 0 && drift.bm25AlignmentScore <= 1);
});

test('15. Spec Drift: clears drift after [ShipPulse Synced] update', () => {
  const { tickets, specPages } = makeCohortFixtures(true);
  const drift = detectSpecSemanticDrift(specPages[0].text, tickets);
  assert.equal(drift.hasDrift, false);
  assert.equal(drift.driftItems.length, 0);
});

test('16. MinHash: flags TD-7 as near-duplicate of TD-1 with >= 55% similarity', () => {
  const { tickets } = makeCohortFixtures(false);
  const dup = detectMinHashDuplicates(tickets, 0.55);
  assert.equal(dup.duplicatePairs.length, 1);
  assert.equal(dup.duplicatePairs[0].duplicateKey, 'TD-7');
  assert.equal(dup.duplicatePairs[0].canonicalKey, 'TD-1');
  assert.ok(dup.duplicatePairs[0].similarityPct >= 55);
});

test('17. MinHash: clears duplicate alert once TD-7 is triaged', () => {
  const { tickets } = makeCohortFixtures(true);
  const dup = detectMinHashDuplicates(tickets, 0.65);
  assert.equal(dup.duplicatePairs.length, 0);
});

test('18. Unified Pulse: transitions from RED (<= 3 bullets) to GREEN after remediation', () => {
  const before = evaluateSprintPulse(makeCohortFixtures(false));
  assert.equal(before.trafficLight, 'RED');
  assert.ok(before.topBullets.length >= 1 && before.topBullets.length <= 3);
  assert.ok(before.kpis.alertCount >= 2);

  const after = evaluateSprintPulse(makeCohortFixtures(true));
  assert.equal(after.trafficLight, 'GREEN');
  assert.ok(after.kpis.onTimePct >= 80);
  assert.equal(after.kpis.rootBlockerCount, 0);
  assert.equal(after.kpis.alertCount, 0);
  assert.ok(after.topBullets.length <= 3);
});
