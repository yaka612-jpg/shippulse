import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
  useProductContext,
} from '@forge/react';
import { invoke } from '@forge/bridge';

function lightToAppearance(light) {
  if (light === 'GREEN') return 'success';
  if (light === 'YELLOW') return 'moved';
  return 'removed';
}

function lightToSection(light) {
  if (light === 'GREEN') return 'confirmation';
  if (light === 'YELLOW') return 'warning';
  return 'error';
}

function roleToAppearance(role) {
  if (role === 'BLOCKER') return 'removed';
  if (role === 'UNBLOCKED') return 'success';
  if (role === 'DEFERRED' || role === 'DUPLICATE') return 'moved';
  return 'inprogress';
}

function ProjectPulseView() {
  const [pulse, setPulse] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const loadPulse = () => {
    setError(null);
    invoke('getProjectPulse')
      .then(setPulse)
      .catch((err) => setError(err?.message || 'Load failed.'));
  };

  useEffect(() => {
    loadPulse();
  }, []);

  const handleSeed = async () => {
    setBusy(true);
    setError(null);
    try {
      await invoke('seedDevSprint');
      loadPulse();
    } catch (err) {
      setError(err?.message || 'Seed failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleFixAll = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await invoke('applySprintFixes');
      if (res?.pulse) setPulse(res.pulse);
      else loadPulse();
    } catch (err) {
      setError(err?.message || 'Fix failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await invoke('resetSprintDemo');
      setPulse(res);
    } catch (err) {
      setError(err?.message || 'Reset failed.');
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return <SectionMessage appearance="error" title="Error"><Text>{`• ${error}`}</Text></SectionMessage>;
  }
  if (!pulse) {
    return <Inline space="space.100"><Spinner size="small" /><Text>Checking sprint pulse...</Text></Inline>;
  }

  return (
    <Stack space="space.200">
      <Inline spread="space-between" alignBlock="center">
        <Inline space="space.100" alignBlock="center">
          <Heading as="h2">ShipPulse</Heading>
          <Lozenge appearance={lightToAppearance(pulse.trafficLight)}>{pulse.verdictLabel}</Lozenge>
        </Inline>
        <Inline space="space.100">
          {!pulse.seeded ? (
            <Button appearance="primary" isDisabled={busy} onClick={handleSeed}>
              {busy ? 'Seeding...' : 'Seed Dev Sprint'}
            </Button>
          ) : pulse.trafficLight !== 'GREEN' ? (
            <Button appearance="primary" isDisabled={busy} onClick={handleFixAll}>
              {busy ? 'Fixing...' : 'Fix All: Sync Spec & Balance Sprint'}
            </Button>
          ) : (
            <Button appearance="subtle" isDisabled={busy} onClick={handleReset}>
              {busy ? 'Resetting...' : 'Reset Demo'}
            </Button>
          )}
          <Button appearance="subtle" isDisabled={busy} onClick={loadPulse}>Refresh</Button>
        </Inline>
      </Inline>

      {pulse.seeded && (
        <Inline space="space.100">
          <Badge appearance={pulse.kpis.onTimePct >= 75 ? 'added' : 'removed'}>
            {`${pulse.kpis.onTimePct}% On-Time`}
          </Badge>
          <Badge appearance={pulse.kpis.rootBlockerCount > 0 ? 'removed' : 'added'}>
            {`${pulse.kpis.rootBlockerCount} Root Blocker (${pulse.kpis.stuckCount} Stuck)`}
          </Badge>
          <Badge appearance={pulse.kpis.alertCount > 0 ? 'important' : 'added'}>
            {`${pulse.kpis.alertCount} Spec & Bug Alerts`}
          </Badge>
        </Inline>
      )}

      <SectionMessage appearance={lightToSection(pulse.trafficLight)} title={pulse.trafficLight === 'GREEN' ? 'Ready to Ship' : 'Action Needed'}>
        {pulse.topBullets.slice(0, 3).map((b, i) => (
          <Text key={i}>{`• ${b}`}</Text>
        ))}
      </SectionMessage>

      {pulse.tickets && pulse.tickets.length > 0 && (
        <Stack space="space.050">
          {pulse.tickets.map((t) => (
            <Box key={t.key} padding="space.050">
              <Inline spread="space-between" alignBlock="center">
                <Inline space="space.100" alignBlock="center">
                  <Lozenge appearance={roleToAppearance(t.role)}>{t.role}</Lozenge>
                  <Strong>{t.key}</Strong>
                  <Text>{`• ${t.summary}`}</Text>
                </Inline>
                <Badge appearance="primary">{`${t.points} pts`}</Badge>
              </Inline>
            </Box>
          ))}
        </Stack>
      )}
    </Stack>
  );
}

function IssueGuardView() {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const load = () => {
    setError(null);
    invoke('getIssueGuard')
      .then(setData)
      .catch((err) => setError(err?.message || 'Load failed.'));
  };

  useEffect(() => {
    load();
  }, []);

  const handleFixAll = async () => {
    setBusy(true);
    try {
      await invoke('applySprintFixes');
      load();
    } catch (err) {
      setError(err?.message || 'Fix failed.');
    } finally {
      setBusy(false);
    }
  };

  if (error) return <SectionMessage appearance="error" title="Error"><Text>{`• ${error}`}</Text></SectionMessage>;
  if (!data) return <Inline space="space.100"><Spinner size="small" /><Text>Checking ticket...</Text></Inline>;

  return (
    <Stack space="space.150">
      <Inline spread="space-between" alignBlock="center">
        <Heading as="h3">ShipPulse Guard</Heading>
        <Lozenge appearance={lightToAppearance(data.trafficLight)}>{data.verdictLabel}</Lozenge>
      </Inline>

      <Inline space="space.100">
        <Badge appearance={data.kpis.onTimePct >= 75 ? 'added' : 'removed'}>{`${data.kpis.onTimePct}% On-Time`}</Badge>
        <Badge appearance={data.kpis.rootBlockerCount > 0 ? 'removed' : 'added'}>{`${data.kpis.rootBlockerCount} Blocker`}</Badge>
        <Badge appearance={data.kpis.alertCount > 0 ? 'important' : 'added'}>{`${data.kpis.alertCount} Alerts`}</Badge>
      </Inline>

      <SectionMessage appearance={lightToSection(data.trafficLight)} title={data.issueKey}>
        {data.issueBullets.slice(0, 3).map((b, i) => (
          <Text key={i}>{`• ${b}`}</Text>
        ))}
      </SectionMessage>

      {data.trafficLight !== 'GREEN' && (
        <Button appearance="primary" isDisabled={busy} onClick={handleFixAll}>
          {busy ? 'Fixing...' : 'Fix All: Sync Spec & Balance Sprint'}
        </Button>
      )}
    </Stack>
  );
}

function ConfluenceSpecBylineView() {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const load = () => {
    setError(null);
    invoke('getConfluenceSpecSync')
      .then(setData)
      .catch((err) => setError(err?.message || 'Load failed.'));
  };

  useEffect(() => {
    load();
  }, []);

  const handleSync = async () => {
    setBusy(true);
    try {
      await invoke('syncConfluenceSpec', { pageId: data?.page?.id, projectKey: data?.projectKey });
      load();
    } catch (err) {
      setError(err?.message || 'Sync failed.');
    } finally {
      setBusy(false);
    }
  };

  if (error) return <SectionMessage appearance="error" title="Error"><Text>{`• ${error}`}</Text></SectionMessage>;
  if (!data) return <Inline space="space.100"><Spinner size="small" /><Text>Checking spec...</Text></Inline>;

  return (
    <Stack space="space.150">
      <Inline spread="space-between" alignBlock="center">
        <Heading as="h3">ShipPulse Spec Sync</Heading>
        <Lozenge appearance={lightToAppearance(data.trafficLight)}>{data.verdictLabel}</Lozenge>
      </Inline>

      <Inline space="space.100">
        <Badge appearance="primary">{`${data.linkedCount} Jira Tickets`}</Badge>
        <Badge appearance={data.driftCount > 0 ? 'removed' : 'added'}>{`${data.driftCount} Drift`}</Badge>
        <Badge appearance="added">{`v${data.page.versionNumber}`}</Badge>
      </Inline>

      <SectionMessage appearance={lightToSection(data.trafficLight)} title={data.page.title}>
        {data.bullets.slice(0, 3).map((b, i) => (
          <Text key={i}>{`• ${b}`}</Text>
        ))}
      </SectionMessage>

      {data.driftCount > 0 && (
        <Button appearance="primary" isDisabled={busy} onClick={handleSync}>
          {busy ? 'Syncing...' : '1-Click Sync Spec from Jira'}
        </Button>
      )}
    </Stack>
  );
}

function App() {
  const context = useProductContext();
  if (!context) return <Spinner size="small" />;
  const extType = context?.extension?.type || '';
  if (extType === 'confluence:contentBylineItem') return <ConfluenceSpecBylineView />;
  if (extType === 'jira:projectPage') return <ProjectPulseView />;
  return <IssueGuardView />;
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
