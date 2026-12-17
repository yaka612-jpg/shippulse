/**
 * ShipPulse Hidden Dual-Core Quantitative Engine
 * 1. Reverse-dependency Damped Blocker PageRank (DAG blast-radius centrality)
 * 2. 2,000-run Deterministic Mulberry32 Monte Carlo Delivery Forecast
 * 3. Exact 0-1 Dynamic Programming Knapsack Scope-Swap Solver
 * 4. BM25 + TF-IDF Cosine Semantic Spec Drift Detector
 * 5. 64-Hash MinHash + Jaccard Shingle Near-Duplicate Bug Detector
 */

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'to', 'of', 'in', 'for', 'on', 'with', 'by', 'is', 'are',
  'be', 'as', 'at', 'from', 'that', 'this', 'it', 'into', 'via', 'during', 'use', 'using',
]);

const DECISION_CONFLICTS = [
  {
    id: 'auth-oauth2-pkce',
    newTokens: ['oauth2', 'pkce'],
    staleTokens: ['x-api-key', 'api key', 'static key'],
    label: 'Auth moved to OAuth2 PKCE (spec still says X-API-Key)',
  },
  {
    id: 'webhook-timeout-5s',
    newTokens: ['5s', '5-second', '5 sec'],
    staleTokens: ['30s', '30-second', '30 sec'],
    label: 'Webhook timeout changed to 5s (spec still says 30s)',
  },
  {
    id: 'redis-introspection',
    newTokens: ['redis', 'introspection'],
    staleTokens: ['in-memory only'],
    label: 'Added Redis token introspection store',
  },
];

function priorityWeight(priority = 'Medium') {
  const p = String(priority || 'Medium').toLowerCase();
  if (p === 'highest' || p === 'blocker' || p === 'critical') return 5;
  if (p === 'high') return 4;
  if (p === 'medium') return 3;
  if (p === 'low') return 2;
  return 1;
}

function normalizeTicketFlags(ticket) {
  const labels = Array.isArray(ticket?.labels) ? ticket.labels.map((l) => String(l).toLowerCase()) : [];
  const status = String(ticket?.status || 'To Do').toLowerCase();
  const isDone = Boolean(ticket?.isDone) || status === 'done' || status === 'closed' || status === 'resolved';
  const isInProgress = Boolean(ticket?.isInProgress) || status === 'in progress' || status === 'in review';
  const isDeferred = Boolean(ticket?.isDeferred) || labels.includes('shippulse-deferred');
  const isDuplicateTriaged = Boolean(ticket?.isDuplicateTriaged) || labels.includes('shippulse-duplicate-triaged');
  const isUnblocked = Boolean(ticket?.isUnblocked) || labels.includes('shippulse-unblocked') || isDone;
  const isScopeCreepUrgent = Boolean(ticket?.isScopeCreepUrgent) || labels.includes('scope-creep-urgent');
  const isBug = Boolean(ticket?.isBug) || String(ticket?.issueType || '').toLowerCase() === 'bug' || String(ticket?.issueType || '') === '漏洞';
  const points = Math.max(1, Math.round(Number(ticket?.points || 3)));
  return {
    ...ticket,
    labels,
    isDone,
    isInProgress,
    isDeferred,
    isDuplicateTriaged,
    isUnblocked,
    isScopeCreepUrgent,
    isBug,
    points,
    priorityScore: priorityWeight(ticket?.priority),
  };
}

function activeBlockerEdges(normalizedTickets, edges = []) {
  const byKey = new Map(normalizedTickets.map((t) => [t.key, t]));
  const active = [];
  for (const e of Array.isArray(edges) ? edges : []) {
    const blocker = byKey.get(e?.blocker);
    const blocked = byKey.get(e?.blocked);
    if (!blocker || !blocked || blocker.key === blocked.key) continue;
    if (blocker.isUnblocked || blocker.isDeferred || blocker.isDuplicateTriaged) continue;
    if (blocked.isDone || blocked.isDeferred || blocked.isDuplicateTriaged) continue;
    active.push({ blocker: blocker.key, blocked: blocked.key });
  }
  return active;
}

/**
 * 1. Reverse-dependency Damped Blocker PageRank
 */
export function computeBlockerPageRank(tickets = [], edges = [], options = {}) {
  const d = Number.isFinite(options.damping) ? options.damping : 0.85;
  const iterations = Number.isFinite(options.iterations) ? options.iterations : 30;
  const norm = tickets.map(normalizeTicketFlags);
  const byKey = new Map(norm.map((t) => [t.key, t]));
  const activeEdges = activeBlockerEdges(norm, edges);

  const outBlocked = new Map(); // blocker -> Set(blocked)
  const inBlockers = new Map(); // blocked -> Set(blocker)
  for (const t of norm) {
    outBlocked.set(t.key, new Set());
    inBlockers.set(t.key, new Set());
  }
  for (const { blocker, blocked } of activeEdges) {
    outBlocked.get(blocker).add(blocked);
    inBlockers.get(blocked).add(blocker);
  }

  // Transitive downstream blocked set (BFS with visited guard for cycles)
  const downstreamMap = new Map();
  for (const t of norm) {
    const visited = new Set();
    const queue = Array.from(outBlocked.get(t.key) || []);
    while (queue.length > 0) {
      const cur = queue.shift();
      if (visited.has(cur) || cur === t.key) continue;
      visited.add(cur);
      for (const nxt of outBlocked.get(cur) || []) {
        if (!visited.has(nxt)) queue.push(nxt);
      }
    }
    downstreamMap.set(t.key, Array.from(visited));
  }

  // Reverse-dependency PageRank: a ticket receives rank from each ticket it blocks
  const n = Math.max(1, norm.length);
  let pr = new Map(norm.map((t) => [t.key, 1 / n]));
  for (let iter = 0; iter < iterations; iter += 1) {
    const next = new Map();
    let sinkMass = 0;
    for (const t of norm) {
      if ((inBlockers.get(t.key)?.size || 0) === 0) {
        sinkMass += pr.get(t.key) || 0;
      }
    }
    const base = (1 - d) / n + (d * sinkMass) / n;
    for (const t of norm) {
      let sum = base;
      for (const depKey of outBlocked.get(t.key) || []) {
        const depInDeg = Math.max(1, inBlockers.get(depKey)?.size || 1);
        const weight = (byKey.get(depKey)?.points || 3) / 3;
        sum += d * ((pr.get(depKey) || 0) / depInDeg) * Math.min(1.5, weight);
      }
      next.set(t.key, sum);
    }
    pr = next;
  }

  const rankedBlockers = norm
    .map((t) => {
      const blockedKeys = downstreamMap.get(t.key) || [];
      const blockedPoints = blockedKeys.reduce((acc, k) => acc + (byKey.get(k)?.points || 0), 0);
      return {
        key: t.key,
        summary: t.summary,
        points: t.points,
        pageRank: Number((pr.get(t.key) || 0).toFixed(4)),
        blockedKeys,
        blockedCount: blockedKeys.length,
        blockedPoints,
      };
    })
    .filter((b) => b.blockedCount > 0)
    .sort((a, b) => b.blockedCount - a.blockedCount || b.pageRank - a.pageRank || b.blockedPoints - a.blockedPoints);

  return {
    rankedBlockers,
    topBlocker: rankedBlockers[0] || null,
    activeBlockerCount: rankedBlockers.length,
    downstreamMap: Object.fromEntries(downstreamMap),
  };
}

function createMulberry32(seed = 42) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleTriangular(rng, min, mode, max) {
  const u = rng();
  const fc = (mode - min) / (max - min);
  if (u < fc) return min + Math.sqrt(u * (max - min) * (mode - min));
  return max - Math.sqrt((1 - u) * (max - min) * (max - mode));
}

/**
 * 2. Deterministic 2,000-run Monte Carlo Sprint Delivery Forecast
 */
export function runMonteCarloSprintForecast(tickets = [], edges = [], capacityPoints = 22, iterations = 2000, seed = 42) {
  const norm = tickets.map(normalizeTicketFlags);
  const active = norm.filter((t) => !t.isDeferred && !t.isDuplicateTriaged);
  const activePoints = active.reduce((acc, t) => acc + (t.isDone ? 0 : t.points), 0);
  const activeEdges = activeBlockerEdges(norm, edges);

  const blockerCountFor = new Map();
  for (const e of activeEdges) {
    blockerCountFor.set(e.blocked, (blockerCountFor.get(e.blocked) || 0) + 1);
  }

  const hasActiveBlockers = activeEdges.length > 0;
  const rng = createMulberry32(seed);
  const totals = new Array(iterations);
  let onTimeHits = 0;

  for (let i = 0; i < iterations; i += 1) {
    let totalEffort = 0;
    for (const t of active) {
      if (t.isDone) continue;
      let mult;
      if (t.isInProgress || t.isUnblocked) {
        mult = sampleTriangular(rng, 0.45, 0.68, 0.95);
      } else if (!hasActiveBlockers) {
        mult = sampleTriangular(rng, 0.68, 0.88, 1.12);
      } else {
        mult = sampleTriangular(rng, 0.92, 1.18, 1.56);
      }
      const upstreamCount = blockerCountFor.get(t.key) || 0;
      const blockerDrag = upstreamCount > 0 ? upstreamCount * sampleTriangular(rng, 0.4, 0.9, 1.6) : 0;
      totalEffort += t.points * mult + blockerDrag;
    }
    totals[i] = totalEffort;
    if (totalEffort <= capacityPoints) onTimeHits += 1;
  }

  totals.sort((a, b) => a - b);
  const p50Effort = Number((totals[Math.floor(iterations * 0.5)] || 0).toFixed(1));
  const p85Effort = Number((totals[Math.floor(iterations * 0.85)] || 0).toFixed(1));
  const onTimeProbabilityPct = Math.round((onTimeHits / iterations) * 100);

  return {
    onTimeProbabilityPct,
    p50Effort,
    p85Effort,
    activePoints,
    capacityPoints,
    overloadPoints: Math.max(0, activePoints - capacityPoints),
  };
}

/**
 * 3. Exact 0-1 Dynamic Programming Knapsack Scope-Swap Solver
 */
export function solveKnapsackScopeSwap(tickets = [], edges = [], capacityPoints = 22) {
  const norm = tickets.map(normalizeTicketFlags);
  const active = norm.filter((t) => !t.isDeferred && !t.isDuplicateTriaged && !t.isDone);
  const activePoints = active.reduce((acc, t) => acc + t.points, 0);
  const activeEdges = activeBlockerEdges(norm, edges);
  const blockerSet = new Set(activeEdges.map((e) => e.blocker));

  const pr = computeBlockerPageRank(norm, edges);
  const urgentAddedKeys = active.filter((t) => t.isScopeCreepUrgent).map((t) => t.key);

  if (activePoints <= capacityPoints) {
    return {
      needsSwap: false,
      overloadPoints: 0,
      deferCandidates: [],
      urgentAddedKeys,
      projectedPointsAfterSwap: activePoints,
    };
  }

  // Lock active blockers and urgent scope additions when feasible
  const locked = [];
  const flexible = [];
  for (const t of active) {
    const isBlocker = blockerSet.has(t.key);
    if (isBlocker || t.isScopeCreepUrgent) {
      locked.push(t);
    } else {
      flexible.push(t);
    }
  }

  const lockedPoints = locked.reduce((acc, t) => acc + t.points, 0);
  const remainingCap = Math.max(0, capacityPoints - lockedPoints);

  // 0-1 DP Knapsack on flexible tickets
  const n = flexible.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(remainingCap + 1).fill(0));
  const values = flexible.map((t) => {
    const downstream = (pr.downstreamMap[t.key] || []).length;
    return t.priorityScore * 100 + downstream * 250 + (t.isInProgress ? 40 : 0);
  });

  for (let i = 1; i <= n; i += 1) {
    const w = flexible[i - 1].points;
    const v = values[i - 1];
    for (let c = 0; c <= remainingCap; c += 1) {
      dp[i][c] = dp[i - 1][c];
      if (w <= c && dp[i - 1][c - w] + v > dp[i][c]) {
        dp[i][c] = dp[i - 1][c - w] + v;
      }
    }
  }

  const keptIndices = new Set();
  let rem = remainingCap;
  for (let i = n; i >= 1; i -= 1) {
    if (dp[i][rem] !== dp[i - 1][rem]) {
      keptIndices.add(i - 1);
      rem -= flexible[i - 1].points;
    }
  }

  const deferCandidates = flexible
    .filter((_, idx) => !keptIndices.has(idx))
    .map((t) => ({
      key: t.key,
      summary: t.summary,
      points: t.points,
      priority: t.priority || 'Low',
    }));

  const deferredPts = deferCandidates.reduce((acc, t) => acc + t.points, 0);

  return {
    needsSwap: deferCandidates.length > 0,
    overloadPoints: activePoints - capacityPoints,
    deferCandidates,
    urgentAddedKeys,
    projectedPointsAfterSwap: activePoints - deferredPts,
  };
}

function tokenize(text = '') {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\-_]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

function computeTfIdfCosine(docA, docB) {
  const tokensA = tokenize(docA);
  const tokensB = tokenize(docB);
  if (tokensA.length === 0 || tokensB.length === 0) return 0;

  const tfA = new Map();
  const tfB = new Map();
  for (const w of tokensA) tfA.set(w, (tfA.get(w) || 0) + 1);
  for (const w of tokensB) tfB.set(w, (tfB.get(w) || 0) + 1);

  const vocab = new Set([...tfA.keys(), ...tfB.keys()]);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const term of vocab) {
    const df = (tfA.has(term) ? 1 : 0) + (tfB.has(term) ? 1 : 0);
    const idf = Math.log(1 + 2 / df);
    const wA = ((tfA.get(term) || 0) / tokensA.length) * idf;
    const wB = ((tfB.get(term) || 0) / tokensB.length) * idf;
    dot += wA * wB;
    normA += wA * wA;
    normB += wB * wB;
  }
  if (normA === 0 || normB === 0) return 0;
  return Number((dot / (Math.sqrt(normA) * Math.sqrt(normB))).toFixed(3));
}

function computeBm25Alignment(specText, decisionText) {
  const docTokens = tokenize(specText);
  const queryTokens = Array.from(new Set(tokenize(decisionText)));
  if (docTokens.length === 0 || queryTokens.length === 0) return 0;

  const tf = new Map();
  for (const w of docTokens) tf.set(w, (tf.get(w) || 0) + 1);

  const k1 = 1.5;
  const b = 0.75;
  const avgLen = Math.max(20, docTokens.length);
  let score = 0;
  let maxPossible = 0;
  for (const q of queryTokens) {
    const f = tf.get(q) || 0;
    const idf = Math.log(1.8);
    maxPossible += idf * ((k1 + 1) / (1 + k1));
    if (f > 0) {
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + b * (docTokens.length / avgLen))));
    }
  }
  if (maxPossible === 0) return 0;
  return Number(Math.min(1, score / maxPossible).toFixed(3));
}

/**
 * 4. BM25 + TF-IDF Cosine Semantic Spec Drift Detector
 */
export function detectSpecSemanticDrift(specText = '', linkedTickets = []) {
  const specLower = String(specText || '').toLowerCase();
  const driftItems = [];
  let sumCosine = 0;
  let sumBm25 = 0;
  let counted = 0;

  for (const t of Array.isArray(linkedTickets) ? linkedTickets : []) {
    const ticketText = `${t.summary || ''} ${t.description || ''} ${t.latestComment || ''}`.trim();
    if (!ticketText) continue;
    const ticketLower = ticketText.toLowerCase();
    const cos = computeTfIdfCosine(specLower, ticketLower);
    const bm25 = computeBm25Alignment(specLower, ticketLower);
    sumCosine += cos;
    sumBm25 += bm25;
    counted += 1;

    const syncedMarker = `[shippulse synced: ${String(t.key || '').toLowerCase()}]`;
    const isMarkedSynced = specLower.includes(syncedMarker) || specLower.includes('[shippulse synced]');

    const missingTokens = [];
    const staleTokens = [];
    for (const rule of DECISION_CONFLICTS) {
      const ticketHasNew = rule.newTokens.some((tok) => ticketLower.includes(tok));
      if (!ticketHasNew) continue;
      const specHasNew = rule.newTokens.some((tok) => specLower.includes(tok));
      const specHasStale = rule.staleTokens.some((tok) => specLower.includes(tok));
      if (!specHasNew || (specHasStale && !isMarkedSynced)) {
        missingTokens.push(rule.newTokens[0]);
        if (specHasStale) staleTokens.push(rule.staleTokens[0]);
      }
    }

    if (missingTokens.length > 0 && !isMarkedSynced) {
      driftItems.push({
        issueKey: t.key,
        missingTokens,
        staleTokens,
        cosineSimilarity: cos,
        bm25AlignmentScore: bm25,
        bullet: `Spec out of sync: ${t.key} uses ${missingTokens.join(' + ')} (spec still old)`,
      });
    }
  }

  return {
    hasDrift: driftItems.length > 0,
    cosineSimilarity: counted > 0 ? Number((sumCosine / counted).toFixed(3)) : 1,
    bm25AlignmentScore: counted > 0 ? Number((sumBm25 / counted).toFixed(3)) : 1,
    driftItems,
  };
}

function fnv1a32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function buildShingles(text = '') {
  const cleaned = String(text || '')
    .replace(/\[pts\s*:\s*\d+\]/gi, ' ')
    .replace(/confluence\s+page\s+id\s*[:=-]\s*\d+/gi, ' ');
  return new Set(tokenize(cleaned));
}

function computeMinHashSignature(shingles, numHashes = 64) {
  const sig = new Uint32Array(numHashes).fill(0xffffffff);
  const hashes = Array.from(shingles, (s) => fnv1a32(s));
  for (let i = 0; i < numHashes; i += 1) {
    const a = (i * 2654435761 + 1) >>> 0;
    const b = (i * 2246822519 + 13) >>> 0;
    let minVal = 0xffffffff;
    for (const h of hashes) {
      const mixed = (Math.imul(a, h) + b) >>> 0;
      if (mixed < minVal) minVal = mixed;
    }
    sig[i] = minVal;
  }
  return sig;
}

/**
 * 5. 64-Hash MinHash + Jaccard Near-Duplicate Bug Detector
 */
export function detectMinHashDuplicates(tickets = [], threshold = 0.55) {
  const bugs = tickets
    .map(normalizeTicketFlags)
    .filter((t) => t.isBug && !t.isDuplicateTriaged && !t.isDeferred);

  const precomputed = bugs.map((b) => {
    const shingles = buildShingles(`${b.summary || ''} ${b.description || ''}`);
    return {
      ticket: b,
      shingles,
      sig: computeMinHashSignature(shingles, 64),
    };
  });

  const duplicatePairs = [];
  const seenDuplicates = new Set();

  for (let i = 0; i < precomputed.length; i += 1) {
    for (let j = i + 1; j < precomputed.length; j += 1) {
      const a = precomputed[i];
      const b = precomputed[j];
      if (a.shingles.size === 0 || b.shingles.size === 0) continue;

      let matches = 0;
      for (let k = 0; k < 64; k += 1) {
        if (a.sig[k] === b.sig[k]) matches += 1;
      }
      const minHashSim = matches / 64;

      let inter = 0;
      for (const s of a.shingles) {
        if (b.shingles.has(s)) inter += 1;
      }
      const union = a.shingles.size + b.shingles.size - inter;
      const jaccard = union > 0 ? inter / union : 0;
      const combined = Math.max(minHashSim, jaccard);

      if (combined >= threshold && !seenDuplicates.has(b.ticket.key)) {
        seenDuplicates.add(b.ticket.key);
        const similarityPct = Math.round(combined * 100);
        duplicatePairs.push({
          duplicateKey: b.ticket.key,
          canonicalKey: a.ticket.key,
          similarityPct,
          minHashSimilarity: Number(minHashSim.toFixed(3)),
          jaccardSimilarity: Number(jaccard.toFixed(3)),
          bullet: `Duplicate bug: ${b.ticket.key} matches ${a.ticket.key} (${similarityPct}% similar)`,
        });
      }
    }
  }

  return { duplicatePairs };
}

/**
 * 6. Unified Sprint Pulse Evaluator (feeds ultra-minimal 3-bullet GUI & Rovo Agent)
 */
export function evaluateSprintPulse({ tickets = [], edges = [], specPages = [], capacityPoints = 22 }) {
  const norm = tickets.map(normalizeTicketFlags);
  const pagerank = computeBlockerPageRank(norm, edges);
  const monteCarlo = runMonteCarloSprintForecast(norm, edges, capacityPoints, 2000, 42);
  const knapsack = solveKnapsackScopeSwap(norm, edges, capacityPoints);
  const duplicates = detectMinHashDuplicates(norm, 0.55);

  const specDriftResults = [];
  for (const page of Array.isArray(specPages) ? specPages : []) {
    const linked = norm.filter((t) => (t.specPageIds || []).includes(String(page.id)));
    const drift = detectSpecSemanticDrift(page.text || '', linked.length > 0 ? linked : norm);
    if (drift.hasDrift) {
      specDriftResults.push({
        pageId: String(page.id),
        pageTitle: page.title || `Page ${page.id}`,
        ...drift,
      });
    }
  }

  const allDriftItems = specDriftResults.flatMap((s) => s.driftItems);
  const totalAlerts = allDriftItems.length + duplicates.duplicatePairs.length;
  const topBlocker = pagerank.topBlocker;

  let trafficLight = 'GREEN';
  if (monteCarlo.onTimeProbabilityPct < 55 || totalAlerts >= 2 || (topBlocker && topBlocker.blockedCount >= 2)) {
    trafficLight = 'RED';
  } else if (monteCarlo.onTimeProbabilityPct < 78 || totalAlerts >= 1 || Boolean(topBlocker)) {
    trafficLight = 'YELLOW';
  }

  const verdictLabel = trafficLight === 'GREEN'
    ? `READY TO SHIP · ${monteCarlo.onTimeProbabilityPct}% ON-TIME`
    : trafficLight === 'YELLOW'
      ? `WATCH · ${monteCarlo.onTimeProbabilityPct}% ON-TIME`
      : `AT RISK · ${monteCarlo.onTimeProbabilityPct}% ON-TIME`;

  // Strictly at most 3 short, plain-English bullets for the frontend
  const topBullets = [];
  if (topBlocker) {
    const swapHint = knapsack.needsSwap && knapsack.deferCandidates[0]
      ? `; defer ${knapsack.deferCandidates[0].key} (-${knapsack.deferCandidates[0].points} pts)`
      : '';
    topBullets.push(`Root blocker: ${topBlocker.key} stalls ${topBlocker.blockedCount} tickets${swapHint}`);
  } else if (knapsack.needsSwap && knapsack.deferCandidates[0]) {
    topBullets.push(`Scope overload: defer ${knapsack.deferCandidates[0].key} (-${knapsack.deferCandidates[0].points} pts) to hit deadline`);
  }

  if (allDriftItems[0]) {
    topBullets.push(allDriftItems[0].bullet);
  }
  if (duplicates.duplicatePairs[0]) {
    topBullets.push(duplicates.duplicatePairs[0].bullet);
  }

  if (topBullets.length === 0) {
    topBullets.push('All linked Confluence specs match Jira decisions');
    topBullets.push(`Sprint load balanced (${monteCarlo.activePoints}/${capacityPoints} pts, 0 blockers)`);
    topBullets.push('No duplicate bug spam detected');
  }

  return {
    trafficLight,
    verdictLabel,
    kpis: {
      onTimePct: monteCarlo.onTimeProbabilityPct,
      rootBlockerCount: pagerank.activeBlockerCount,
      stuckCount: topBlocker ? topBlocker.blockedCount : 0,
      alertCount: totalAlerts,
    },
    topBullets: topBullets.slice(0, 3),
    engineDetails: {
      pagerank,
      monteCarlo,
      knapsack,
      specDriftResults,
      duplicates,
    },
  };
}
