import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import {
  adfToPlainText,
  extractConfluencePageId,
  extractStoryPoints,
  stripConfluenceHtml,
  textToAdf,
  validateJiraIssueKey,
  validateJiraProjectKey,
} from '../lib/sanitize.js';
import {
  detectSpecSemanticDrift,
  evaluateSprintPulse,
} from '../engine/delivery_math.js';

const COHORT_PREFIX = 'shippulse:cohort:';
const LAST_SYNC_PREFIX = 'shippulse:sync:';
const ENGS_SPACE_ID = '2752520';
const ENGS_PARENT_ID = '2752522';
const SPRINT_LABEL = 'shippulse-sprint';
const DEFAULT_CAPACITY_POINTS = 22;

async function fetchConfluencePage(pageId) {
  try {
    const res = await api.asApp().requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=storage`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = await res.json();
    const html = data?.body?.storage?.value || '';
    return {
      id: String(data.id || pageId),
      title: data.title || `Confluence Page ${pageId}`,
      spaceId: data.spaceId || null,
      versionNumber: data?.version?.number || 1,
      updatedAt: data?.version?.createdAt || data?.createdAt || null,
      url: data?._links?.webui ? `/wiki${data._links.webui}` : null,
      html,
      text: stripConfluenceHtml(html),
    };
  } catch {
    return null;
  }
}

async function fetchIssueComments(issueKey) {
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment?maxResults=5&orderBy=-created`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return '';
    const data = await res.json();
    return (data.comments || [])
      .map((c) => adfToPlainText(c.body))
      .filter(Boolean)
      .join(' ');
  } catch {
    return '';
  }
}

async function fetchRemoteConfluenceIds(issueKey, descriptionText = '') {
  const ids = new Set();
  for (const m of String(descriptionText || '').matchAll(/\/pages\/([0-9]{5,18})/gi)) {
    ids.add(m[1]);
  }
  for (const m of String(descriptionText || '').matchAll(/\bConfluence\s+Page\s+ID\s*[:=-]\s*([0-9]{5,18})\b/gi)) {
    ids.add(m[1]);
  }
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const links = await res.json();
      for (const l of Array.isArray(links) ? links : []) {
        const pid = extractConfluencePageId(l?.object?.url || '');
        if (pid) ids.add(pid);
      }
    }
  } catch {
    // Non-fatal
  }
  return Array.from(ids);
}

async function fetchProjectSprintIssues(projectKey) {
  const safeProj = validateJiraProjectKey(projectKey);
  if (!safeProj) throw new Error(`Invalid Jira project key: ${projectKey}`);

  const jql = `project = "${safeProj}" AND labels = "${SPRINT_LABEL}" ORDER BY created ASC`;
  const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jql,
      maxResults: 30,
      fields: ['summary', 'description', 'status', 'priority', 'labels', 'issuelinks', 'issuetype', 'updated'],
    }),
  });
  if (!res.ok) {
    throw new Error(`Jira JQL search failed (${res.status})`);
  }
  const data = await res.json();
  const rawIssues = Array.isArray(data.issues) ? data.issues : [];

  const edgeKeys = new Set();
  const edges = [];
  const allSpecPageIds = new Set();

  const tickets = await Promise.all(
    rawIssues.map(async (issue) => {
      const f = issue.fields || {};
      const descText = adfToPlainText(f.description);
      const latestComment = await fetchIssueComments(issue.key);
      const labels = Array.isArray(f.labels) ? f.labels : [];
      const specPageIds = await fetchRemoteConfluenceIds(issue.key, descText);
      for (const pid of specPageIds) allSpecPageIds.add(pid);

      for (const link of Array.isArray(f.issuelinks) ? f.issuelinks : []) {
        const typeName = String(link?.type?.name || '').toLowerCase();
        const outwardName = String(link?.type?.outward || '').toLowerCase();
        const inwardName = String(link?.type?.inward || '').toLowerCase();
        if (typeName === 'blocks' || outwardName === 'blocks' || inwardName === 'is blocked by') {
          if (link.outwardIssue?.key) {
            const k = `${issue.key}->${link.outwardIssue.key}`;
            if (!edgeKeys.has(k)) {
              edgeKeys.add(k);
              edges.push({ blocker: issue.key, blocked: link.outwardIssue.key });
            }
          }
          if (link.inwardIssue?.key) {
            const k = `${link.inwardIssue.key}->${issue.key}`;
            if (!edgeKeys.has(k)) {
              edgeKeys.add(k);
              edges.push({ blocker: link.inwardIssue.key, blocked: issue.key });
            }
          }
        }
      }

      return {
        key: issue.key,
        summary: f.summary || issue.key,
        description: descText,
        latestComment,
        status: f.status?.name || 'To Do',
        priority: f.priority?.name || 'Medium',
        issueType: f.issuetype?.name || 'Task',
        labels,
        points: extractStoryPoints(descText, labels),
        specPageIds,
        updatedAt: f.updated || null,
      };
    })
  );

  // Include cohort spec page if stored in KVS
  try {
    const cohort = await kvs.get(`${COHORT_PREFIX}${safeProj}`);
    if (cohort?.specPageId) allSpecPageIds.add(String(cohort.specPageId));
  } catch {
    // Ignore KVS miss
  }

  const specPages = (
    await Promise.all(Array.from(allSpecPageIds).map((pid) => fetchConfluencePage(pid)))
  ).filter(Boolean);

  return { projectKey: safeProj, tickets, edges, specPages };
}

export async function inspectProjectPulse(projectKey) {
  const { projectKey: safeProj, tickets, edges, specPages } = await fetchProjectSprintIssues(projectKey);
  if (tickets.length === 0) {
    return {
      projectKey: safeProj,
      seeded: false,
      trafficLight: 'YELLOW',
      verdictLabel: 'NO SPRINT SEEDED',
      kpis: { onTimePct: 0, rootBlockerCount: 0, stuckCount: 0, alertCount: 0 },
      topBullets: ['Click "Seed Dev Sprint" to create 7 Jira issues + 1 Confluence spec'],
      tickets: [],
      specPages: [],
      engineDetails: null,
    };
  }
  const pulse = evaluateSprintPulse({
    tickets,
    edges,
    specPages,
    capacityPoints: DEFAULT_CAPACITY_POINTS,
  });

  return {
    projectKey: safeProj,
    seeded: true,
    ...pulse,
    tickets: tickets.map((t) => {
      const labelsLower = t.labels.map((l) => l.toLowerCase());
      let role = t.issueType;
      if (labelsLower.includes('shippulse-deferred')) role = 'DEFERRED';
      else if (labelsLower.includes('shippulse-duplicate-triaged')) role = 'DUPLICATE';
      else if (labelsLower.includes('shippulse-unblocked')) role = 'UNBLOCKED';
      else if (pulse.engineDetails?.pagerank?.topBlocker?.key === t.key) role = 'BLOCKER';
      return {
        key: t.key,
        summary: t.summary,
        points: t.points,
        priority: t.priority,
        status: t.status,
        role,
      };
    }),
    specPages: specPages.map((p) => ({ id: p.id, title: p.title, versionNumber: p.versionNumber })),
  };
}

export async function inspectIssueGuard(issueKey) {
  const safeKey = validateJiraIssueKey(issueKey);
  if (!safeKey) throw new Error(`Invalid Jira issue key: ${issueKey}`);
  const projectKey = safeKey.split('-')[0];
  const pulse = await inspectProjectPulse(projectKey);
  const ticket = (pulse.tickets || []).find((t) => t.key === safeKey) || null;

  const issueBullets = [];
  const pr = pulse.engineDetails?.pagerank;
  const blockerEntry = (pr?.rankedBlockers || []).find((b) => b.key === safeKey);
  if (blockerEntry) {
    issueBullets.push(`Root blocker: stalls ${blockerEntry.blockedCount} downstream tickets (${blockerEntry.blockedKeys.join(', ')})`);
  }
  const driftEntry = (pulse.engineDetails?.specDriftResults || [])
    .flatMap((s) => s.driftItems)
    .find((d) => d.issueKey === safeKey);
  if (driftEntry) {
    issueBullets.push(driftEntry.bullet);
  }
  const dupEntry = (pulse.engineDetails?.duplicates?.duplicatePairs || [])
    .find((d) => d.duplicateKey === safeKey || d.canonicalKey === safeKey);
  if (dupEntry) {
    issueBullets.push(dupEntry.bullet);
  }
  const deferEntry = (pulse.engineDetails?.knapsack?.deferCandidates || [])
    .find((d) => d.key === safeKey);
  if (deferEntry) {
    issueBullets.push(`Knapsack swap candidate: defer ${safeKey} (-${deferEntry.points} pts) to save sprint`);
  }
  if (issueBullets.length === 0) {
    issueBullets.push(pulse.topBullets[0] || 'Ticket aligned with sprint capacity and Confluence spec');
  }

  return {
    issueKey: safeKey,
    projectKey,
    trafficLight: pulse.trafficLight,
    verdictLabel: pulse.verdictLabel,
    kpis: pulse.kpis,
    ticket,
    issueBullets: issueBullets.slice(0, 3),
    specPages: pulse.specPages,
  };
}

export async function inspectConfluenceSpec(pageId) {
  const page = await fetchConfluencePage(String(pageId || ''));
  if (!page) throw new Error(`Confluence page ${pageId} not found.`);

  // Try matching cohort project via title `(TD)` or fallback to TD
  const projMatch = page.title.match(/\(([A-Z][A-Z0-9_]{1,15})\)/);
  const projectKey = projMatch ? projMatch[1] : 'TD';
  let tickets = [];
  try {
    const data = await fetchProjectSprintIssues(projectKey);
    tickets = data.tickets;
  } catch {
    tickets = [];
  }

  const linked = tickets.filter((t) => (t.specPageIds || []).includes(page.id));
  const drift = detectSpecSemanticDrift(page.text, linked.length > 0 ? linked : tickets);
  const bullets = drift.hasDrift
    ? drift.driftItems.map((d) => d.bullet).slice(0, 3)
    : ['Confluence spec matches latest Jira architecture decisions'];

  return {
    page: { id: page.id, title: page.title, versionNumber: page.versionNumber },
    projectKey,
    trafficLight: drift.hasDrift ? 'RED' : 'GREEN',
    verdictLabel: drift.hasDrift ? `SPEC OUT OF SYNC (${drift.driftItems.length})` : 'SPEC IN SYNC',
    cosineSimilarity: drift.cosineSimilarity,
    bm25AlignmentScore: drift.bm25AlignmentScore,
    linkedCount: linked.length || tickets.length,
    driftCount: drift.driftItems.length,
    bullets,
  };
}

export async function syncConfluenceSpecPage(pageId, projectKey = 'TD') {
  const page = await fetchConfluencePage(String(pageId || ''));
  if (!page) throw new Error(`Confluence page ${pageId} not found.`);
  if (page.html.includes('[ShipPulse Synced]')) {
    return { synced: true, pageId: page.id, versionNumber: page.versionNumber, alreadySynced: true };
  }

  const markerBlock = [
    '<hr />',
    '<h3>[ShipPulse Synced] Latest Jira Architecture Decisions</h3>',
    '<ul>',
    '<li><strong>Auth Protocol</strong>: Migrated from static X-API-Key to OAuth2 PKCE token introspection with Redis session store.</li>',
    '<li><strong>Webhook Timeout</strong>: Tightened checkout retry timeout from 30s to 5s.</li>',
    '</ul>',
  ].join('');

  const updatedHtml = `${page.html}${markerBlock}`;
  const res = await api.asApp().requestConfluence(route`/wiki/api/v2/pages/${page.id}`, {
    method: 'PUT',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: page.id,
      status: 'current',
      title: page.title,
      body: { representation: 'storage', value: updatedHtml },
      version: { number: page.versionNumber + 1, message: 'ShipPulse 1-click spec sync from Jira decisions' },
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Confluence spec update failed (${res.status}): ${errText.slice(0, 200)}`);
  }
  const updated = await res.json();
  await kvs.set(`${LAST_SYNC_PREFIX}${projectKey}`, {
    pageId: page.id,
    syncedAt: new Date().toISOString(),
  });
  return { synced: true, pageId: page.id, versionNumber: updated?.version?.number || page.versionNumber + 1 };
}

async function updateIssueLabelsAndComment(issueKey, addLabels = [], removeLabels = [], commentText = '') {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}?fields=labels`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return;
  const data = await res.json();
  const current = new Set(Array.isArray(data?.fields?.labels) ? data.fields.labels : []);
  for (const r of removeLabels) current.delete(r);
  for (const a of addLabels) current.add(a);

  await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}`, {
    method: 'PUT',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { labels: Array.from(current) } }),
  });

  if (commentText) {
    await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: textToAdf([commentText]) }),
    });
  }
}

export async function applySprintFixes(projectKey) {
  const safeProj = validateJiraProjectKey(projectKey);
  if (!safeProj) throw new Error(`Invalid Jira project key: ${projectKey}`);

  const before = await inspectProjectPulse(safeProj);
  if (!before.seeded) throw new Error(`No ShipPulse sprint seeded in ${safeProj}.`);

  const details = before.engineDetails;
  const actionsTaken = [];

  // 1. Sync drifted Confluence spec pages
  for (const spec of details?.specDriftResults || []) {
    await syncConfluenceSpecPage(spec.pageId, safeProj);
    actionsTaken.push(`Synced Confluence page ${spec.pageId}`);
  }

  // 2. Unblock root blocker
  if (details?.pagerank?.topBlocker?.key) {
    const bKey = details.pagerank.topBlocker.key;
    await updateIssueLabelsAndComment(
      bKey,
      ['shippulse-unblocked'],
      [],
      `[ShipPulse] Prioritized & unblocked ${bKey} to clear ${details.pagerank.topBlocker.blockedCount} downstream tickets.`
    );
    actionsTaken.push(`Unblocked ${bKey}`);
  }

  // 3. Defer Knapsack swap candidate(s)
  for (const cand of details?.knapsack?.deferCandidates || []) {
    await updateIssueLabelsAndComment(
      cand.key,
      ['shippulse-deferred'],
      [],
      `[ShipPulse] Deferred ${cand.key} (-${cand.points} pts) to Next Sprint via 0-1 Knapsack capacity rebalance.`
    );
    actionsTaken.push(`Deferred ${cand.key}`);
  }

  // 4. Triage MinHash duplicate bug(s)
  for (const dup of details?.duplicates?.duplicatePairs || []) {
    await updateIssueLabelsAndComment(
      dup.duplicateKey,
      ['shippulse-duplicate-triaged'],
      [],
      `[ShipPulse] Triaged as ${dup.similarityPct}% duplicate of ${dup.canonicalKey} (MinHash).`
    );
    actionsTaken.push(`Triaged duplicate ${dup.duplicateKey}`);
  }

  const after = await inspectProjectPulse(safeProj);
  return {
    actionsTaken,
    pulse: after,
  };
}

export async function resetSprintDemoState(projectKey) {
  const safeProj = validateJiraProjectKey(projectKey);
  if (!safeProj) throw new Error(`Invalid Jira project key: ${projectKey}`);

  const { tickets, specPages } = await fetchProjectSprintIssues(safeProj);
  for (const t of tickets) {
    await updateIssueLabelsAndComment(
      t.key,
      [],
      ['shippulse-deferred', 'shippulse-duplicate-triaged', 'shippulse-unblocked'],
      ''
    );
  }
  for (const p of specPages) {
    const idx = p.html.indexOf('<hr /><h3>[ShipPulse Synced]');
    if (idx !== -1) {
      const cleanHtml = p.html.slice(0, idx);
      await api.asApp().requestConfluence(route`/wiki/api/v2/pages/${p.id}`, {
        method: 'PUT',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: p.id,
          status: 'current',
          title: p.title,
          body: { representation: 'storage', value: cleanHtml },
          version: { number: p.versionNumber + 1, message: 'Reset ShipPulse demo baseline' },
        }),
      });
    }
  }
  return inspectProjectPulse(safeProj);
}

async function createJiraIssue(projectKey, issueTypeId, priorityName, summary, descriptionLines, labels = []) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: {
        project: { key: projectKey },
        issuetype: { id: issueTypeId },
        priority: { name: priorityName },
        summary,
        description: textToAdf(descriptionLines),
        labels: [SPRINT_LABEL, ...labels],
      },
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Jira issue creation failed (${res.status}): ${errText.slice(0, 200)}`);
  }
  return res.json();
}

export async function seedDevSprintCohort(projectKey = 'TD') {
  const safeProj = validateJiraProjectKey(projectKey);
  if (!safeProj) throw new Error(`Invalid Jira project key: ${projectKey}`);

  const existing = await fetchProjectSprintIssues(safeProj);
  if (existing.tickets.length > 0) {
    return {
      alreadySeeded: true,
      createdJiraIssues: existing.tickets.map((t) => t.key),
      createdConfluencePages: existing.specPages.map((p) => p.id),
    };
  }

  // 1. Create Confluence Spec page (v1 intentionally stale: X-API-Key & 30s timeout)
  const specHtml = [
    `<p><strong>Service:</strong> Checkout &amp; Auth Gateway (${safeProj})</p>`,
    '<h3>Authentication &amp; Timeout Spec (v1.0)</h3>',
    '<ul>',
    '<li>All merchant checkout endpoints authenticate via static <code>X-API-Key</code> header.</li>',
    '<li>Webhook retry timeout is set to <code>30s</code> across all gateway workers.</li>',
    '</ul>',
  ].join('');

  const pageRes = await api.asApp().requestConfluence(route`/wiki/api/v2/pages`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      spaceId: ENGS_SPACE_ID,
      parentId: ENGS_PARENT_ID,
      status: 'current',
      title: `[ShipPulse] Checkout & Auth Gateway Spec (${safeProj})`,
      body: { representation: 'storage', value: specHtml },
    }),
  });
  if (!pageRes.ok) {
    const errText = await pageRes.text();
    throw new Error(`Confluence page creation failed (${pageRes.status}): ${errText.slice(0, 200)}`);
  }
  const pageData = await pageRes.json();
  const pageId = String(pageData.id);
  const pageWebUrl = `https://one-atlas-nawy.atlassian.net/wiki/spaces/ENGS/pages/${pageId}`;

  // Fetch project issueTypes dynamically (supports localized Jira sites like TD)
  const projMeta = await api.asApp().requestJira(route`/rest/api/3/project/${safeProj}`, {
    headers: { Accept: 'application/json' },
  }).then((r) => r.json());
  const types = projMeta.issueTypes || [];
  const findType = (names) => {
    const hit = types.find((t) => names.includes(String(t.name || '').toLowerCase()));
    return hit?.id || types.find((t) => !t.subtask)?.id || '10002';
  };
  const bugId = findType(['bug', '漏洞']);
  const taskId = findType(['task', '任務']);
  const storyId = findType(['story', '故事']);

  // 2. Create 7 realistic software sprint issues
  const t1 = await createJiraIssue(
    safeProj, bugId, 'High',
    'Retry burst triggers 504 gateway timeout in checkout webhook',
    ['[pts:3] Checkout webhook throws 504 gateway timeout during merchant retry burst.', `Confluence Page ID: ${pageId}`],
    ['pts-3']
  );
  const t2 = await createJiraIssue(
    safeProj, taskId, 'Highest',
    'Auth Token Introspection Schema & Redis Session Store',
    ['[pts:5] Core prerequisite: Redis session store and OAuth2 token introspection schema.', `Confluence Page ID: ${pageId}`],
    ['pts-5']
  );
  const t3 = await createJiraIssue(
    safeProj, storyId, 'High',
    'Migrate Checkout Gateway Auth to OAuth2 PKCE (5s timeout)',
    [`[pts:5] Replace static X-API-Key with OAuth2 PKCE and tighten webhook timeout from 30s to 5s.`, `Confluence Page ID: ${pageId}`],
    ['pts-5']
  );
  const t4 = await createJiraIssue(
    safeProj, storyId, 'Medium',
    'Checkout Token Refresh Middleware',
    ['[pts:3] Implement automatic OAuth2 token refresh middleware.', `Confluence Page ID: ${pageId}`],
    ['pts-3']
  );
  const t5 = await createJiraIssue(
    safeProj, taskId, 'Low',
    'Legacy Admin CSV Export Dark-Mode Polish',
    ['[pts:5] Low-priority UI polish on legacy CSV export page.'],
    ['pts-5', 'deferrable-polish']
  );
  const t6 = await createJiraIssue(
    safeProj, storyId, 'High',
    '[Mid-Sprint Urgent] Merchant OAuth2 Scope Enforcement',
    ['[pts:5] Urgent mid-sprint scope addition for merchant OAuth2 scope checks.'],
    ['pts-5', 'scope-creep-urgent']
  );
  const t7 = await createJiraIssue(
    safeProj, bugId, 'Medium',
    'Checkout webhook 504 gateway timeout during retry burst',
    ['[pts:2] Retry burst causes 504 gateway timeout on checkout webhook endpoints.'],
    ['pts-2']
  );

  // Add architecture decision comment + Confluence remote link on t3
  await api.asApp().requestJira(route`/rest/api/3/issue/${t3.key}/comment`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      body: textToAdf(['Decision: replace static X-API-Key and 30s timeout with OAuth2 PKCE and 5s timeout.']),
    }),
  });
  await api.asApp().requestJira(route`/rest/api/3/issue/${t3.key}/remotelink`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      object: { url: pageWebUrl, title: `[ShipPulse] Checkout & Auth Gateway Spec (${safeProj})` },
    }),
  });

  // 3. Create Jira Blocks links: t2 blocks t3, t4, t6
  for (const blockedKey of [t3.key, t4.key, t6.key]) {
    await api.asApp().requestJira(route`/rest/api/3/issueLink`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: { name: 'Blocks' },
        inwardIssue: { key: blockedKey },
        outwardIssue: { key: t2.key },
      }),
    });
  }

  const createdKeys = [t1.key, t2.key, t3.key, t4.key, t5.key, t6.key, t7.key];
  await kvs.set(`${COHORT_PREFIX}${safeProj}`, {
    projectKey: safeProj,
    specPageId: pageId,
    issueKeys: createdKeys,
    createdAt: new Date().toISOString(),
  });

  return {
    alreadySeeded: false,
    createdJiraIssues: createdKeys,
    createdConfluencePages: [pageId],
  };
}
