import ResolverModule from '@forge/resolver';
import { kvs } from '@forge/kvs';
import {
  applySprintFixes,
  inspectConfluenceSpec,
  inspectIssueGuard,
  inspectProjectPulse,
  resetSprintDemoState,
  seedDevSprintCohort,
  syncConfluenceSpecPage,
} from './services/shippulse_service.js';

const Resolver = ResolverModule?.default || ResolverModule;
const resolver = new Resolver();

resolver.define('getProjectPulse', async ({ context }) => {
  const projectKey = context?.extension?.project?.key;
  if (!projectKey) throw new Error('No Jira project context detected.');
  return inspectProjectPulse(projectKey);
});

resolver.define('seedDevSprint', async ({ context }) => {
  const projectKey = context?.extension?.project?.key;
  if (!projectKey) throw new Error('No Jira project context detected.');
  return seedDevSprintCohort(projectKey);
});

resolver.define('applySprintFixes', async ({ context }) => {
  const projectKey = context?.extension?.project?.key;
  if (!projectKey) throw new Error('No Jira project context detected.');
  return applySprintFixes(projectKey);
});

resolver.define('resetSprintDemo', async ({ context }) => {
  const projectKey = context?.extension?.project?.key;
  if (!projectKey) throw new Error('No Jira project context detected.');
  return resetSprintDemoState(projectKey);
});

resolver.define('getIssueGuard', async ({ context }) => {
  const issueKey = context?.extension?.issue?.key;
  if (!issueKey) throw new Error('No Jira issue context detected.');
  return inspectIssueGuard(issueKey);
});

resolver.define('getConfluenceSpecSync', async ({ context }) => {
  const pageId = context?.extension?.content?.id;
  if (!pageId) throw new Error('No Confluence page context detected.');
  return inspectConfluenceSpec(pageId);
});

resolver.define('syncConfluenceSpec', async ({ context, payload }) => {
  const pageId = payload?.pageId || context?.extension?.content?.id;
  if (!pageId) throw new Error('No Confluence page ID provided.');
  return syncConfluenceSpecPage(pageId, payload?.projectKey || 'TD');
});

export const uiResolver = resolver.getDefinitions();

// Rovo Agent & MCP deterministic actions
export async function inspectSprintPulseAction(payload) {
  const projectKey = payload?.projectKey || payload?.project_key || 'TD';
  const pulse = await inspectProjectPulse(projectKey);
  return {
    projectKey: pulse.projectKey,
    trafficLight: pulse.trafficLight,
    verdictLabel: pulse.verdictLabel,
    kpis: pulse.kpis,
    topBullets: pulse.topBullets,
    topBlocker: pulse.engineDetails?.pagerank?.topBlocker || null,
    deferCandidates: pulse.engineDetails?.knapsack?.deferCandidates || [],
    duplicatePairs: pulse.engineDetails?.duplicates?.duplicatePairs || [],
  };
}

export async function detectSpecDriftAction(payload) {
  if (payload?.pageId) {
    return inspectConfluenceSpec(payload.pageId);
  }
  if (payload?.issueKey) {
    return inspectIssueGuard(payload.issueKey);
  }
  return { error: 'Provide either a Confluence pageId or Jira issueKey.' };
}

export async function syncConfluenceSpecAction(payload) {
  const pageId = payload?.pageId || payload?.page_id;
  if (!pageId) return { error: 'Provide Confluence pageId to sync.' };
  return syncConfluenceSpecPage(pageId, payload?.projectKey || 'TD');
}

export async function applyUnblockPlanAction(payload) {
  const projectKey = payload?.projectKey || payload?.project_key || 'TD';
  const res = await applySprintFixes(projectKey);
  return {
    actionsTaken: res.actionsTaken,
    trafficLight: res.pulse.trafficLight,
    verdictLabel: res.pulse.verdictLabel,
    kpis: res.pulse.kpis,
    topBullets: res.pulse.topBullets,
  };
}

export async function onPulseChangeEvent(event) {
  try {
    if (event?.issue?.key) {
      await kvs.set(`pulse:event:issue:${event.issue.key}`, {
        issueKey: event.issue.key,
        updatedAt: new Date().toISOString(),
      });
    } else if (event?.content?.id) {
      await kvs.set(`pulse:event:page:${event.content.id}`, {
        pageId: String(event.content.id),
        updatedAt: new Date().toISOString(),
      });
    }
  } catch {
    // Non-fatal background event snapshot
  }
}
