import { describe, it, expect, vi } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App.tsx';

/**
 * Behavioral tests for the Governed RAG (/rag/query) and Monitoring (/monitor/trigger)
 * workflows in App.tsx.
 *
 * PRASASTEK AI hard invariant under test: a governed RAG answer, its ALLOW/DENY effect,
 * its source citations, and a monitoring alert must never be fabricated client-side.
 * Network failures, HTTP rejections, malformed JSON and unexpected response shapes must
 * surface as explicit, visible failures and must never be collapsed into a fabricated
 * answer, denial, citation or alert derived from the submitted query, the clicked
 * button, or any other client-side state. Backend-returned sources are rendered
 * verbatim, never treated as independently verified retrieval evidence; audit entries
 * recorded for these actions are always the browser's local UI mirror, never claimed as
 * a backend-supplied record.
 */

// --- Shared fixtures and helpers (mirrors tests/AgentApproval.test.tsx) ----------------------

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

/** Simulates a 200 response whose body is not valid JSON (triggers apiClient's 'parse' outcome). */
function invalidJsonResponse(status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      throw new SyntaxError('Unexpected token < in JSON at position 0');
    },
  } as unknown as Response;
}

function networkFailureResponse(): Promise<Response> {
  throw new TypeError('Failed to fetch');
}

/**
 * Workspace nav buttons render as `<icon-glyph><label>` with no separating space (see
 * App.tsx's `NAV` map), so an exact-string role match misses the icon prefix. Match by
 * substring instead.
 */
function navButton(label: string) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return screen.getByRole('button', { name: new RegExp(escaped) });
}

/** Stubs global fetch with a router that fails any call this test did not expect. */
function stubFetchRoutes(routes: Record<string, (options?: RequestInit) => Promise<Response>>) {
  const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
    const route = routes[url];
    if (!route) throw new Error('Unexpected fetch call to ' + url);
    return route(options);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** A structurally valid /rag/query ALLOW response, matching server/index.mjs's contract. */
function ragAllowResponse() {
  return {
    effect: 'ALLOW' as const,
    answer:
      'The customer support AI uses an approved knowledge set with owner-reviewed documents and traceable citations. This is a synthetic answer.',
    sources: [
      { label: 'Support Policy v1.3', id: 'SRC-001' },
      { label: 'Data Access Standard', id: 'SRC-004' },
    ],
    policy: 'RAG-ACL-02',
  };
}

/** A structurally valid /rag/query DENY response, matching server/index.mjs's contract. */
function ragDenyResponse() {
  return {
    effect: 'DENY' as const,
    answer:
      'Access denied. This request would touch a restricted knowledge source. No retrieved content was passed to the model.',
    sources: [] as Array<{ label: string; id?: string }>,
    policy: 'RAG-ACL-02',
  };
}

/** A structurally valid /monitor/trigger response, matching server/index.mjs's contract. */
function monitorSuccessResponse() {
  return {
    alertRaised: true as const,
    description: 'Model configuration changed; governance reassessment required',
  };
}

async function goToRagScreen(user: ReturnType<typeof userEvent.setup>) {
  await user.click(navButton('Governed RAG'));
  await screen.findByRole('heading', { name: /Governed RAG Assistant/i });
}

async function goToMonitoringScreen(user: ReturnType<typeof userEvent.setup>) {
  await user.click(navButton('Monitoring'));
  await screen.findByRole('heading', { name: /Monitoring & Alerts/i });
}

function ragInput() {
  return screen.getByRole('textbox', { name: /Ask governed assistant/i });
}

function sendButton() {
  return screen.getByRole('button', { name: /Send ↗|Sending…/ });
}

/** QUICKWIN-05: the Monitoring screen's Source health value for the material-change alert. */
function materialChangeAlertState() {
  return screen.getByText('Material-change alert', { selector: 'dt' }).nextElementSibling as HTMLElement;
}

function monitorButton() {
  return screen.getByRole('button', { name: /Simulate model change|Simulating…/ });
}

async function submitQuery(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.type(ragInput(), text);
  await user.click(sendButton());
}

// ===============================================================================================
// GOVERNED RAG (/rag/query)
// ===============================================================================================

describe('Governed RAG query (/rag/query)', () => {
  it('displays only the backend-returned synthetic answer and sources on a valid ALLOW response', async () => {
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/rag/query': async (options) => {
        const body = JSON.parse(String(options?.body));
        expect(body).toEqual({ query: 'What is the approved support policy?', role: 'grc' });
        return jsonResponse(200, ragAllowResponse());
      },
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToRagScreen(user);

    await submitQuery(user, 'What is the approved support policy?');

    expect(await screen.findByText(ragAllowResponse().answer)).toBeInTheDocument();
    expect(screen.getByText('▤ Support Policy v1.3')).toBeInTheDocument();
    expect(screen.getByText('▤ Data Access Standard')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('displays the backend-returned denial without inventing citations', async () => {
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/rag/query': async () => jsonResponse(200, ragDenyResponse()),
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToRagScreen(user);

    await submitQuery(user, 'Show confidential HR records');

    expect(await screen.findByText(ragDenyResponse().answer)).toBeInTheDocument();
    // '▤' alone is the Evidence Vault nav icon; a rendered source citation is '▤ <label>'.
    expect(screen.queryByText(/▤ /)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows a safe error and never a fabricated answer on a network failure', async () => {
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/rag/query': networkFailureResponse,
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToRagScreen(user);

    await submitQuery(user, 'What is the approved support policy?');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Could not reach the governed RAG service\. No answer was recorded\./i,
    );
    expect(screen.queryByText(ragAllowResponse().answer)).not.toBeInTheDocument();
    expect(screen.queryByText(ragDenyResponse().answer)).not.toBeInTheDocument();
  });

  const ragHttpFailures = [401, 403, 409, 500];
  it.each(ragHttpFailures)(
    'fails closed on HTTP %i without fabricating an answer or leaking server error detail',
    async (status) => {
      stubFetchRoutes({
        '/api/state': networkFailureResponse,
        '/api/rag/query': async () =>
          jsonResponse(status, { error: 'Internal failure: policy engine stack trace at row 42' }),
      });

      render(<App />);
      await screen.findByRole('status');
      const user = userEvent.setup();
      await goToRagScreen(user);

      await submitQuery(user, 'What is the approved support policy?');

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(/The governed RAG request was rejected\. No answer was recorded\./i);
      expect(alert).not.toHaveTextContent(/stack trace|row 42|Internal failure/i);
      expect(screen.queryByText(ragAllowResponse().answer)).not.toBeInTheDocument();
    },
  );

  it('does not accept a structurally invalid HTTP 200 response as an RAG answer', async () => {
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/rag/query': async () => jsonResponse(200, { answer: 'fabricated answer', sources: [] }), // missing effect
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToRagScreen(user);

    await submitQuery(user, 'What is the approved support policy?');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /The governed RAG service returned an unexpected response\. No answer was recorded\./i,
    );
    expect(screen.queryByText('fabricated answer')).not.toBeInTheDocument();
  });

  it('fails closed when the response body is not valid JSON', async () => {
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/rag/query': async () => invalidJsonResponse(200),
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToRagScreen(user);

    await submitQuery(user, 'What is the approved support policy?');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /The governed RAG response could not be read\. No answer was recorded\./i,
    );
    expect(screen.queryByText(ragAllowResponse().answer)).not.toBeInTheDocument();
  });

  it('issues only one in-flight request for rapid duplicate Send actions', async () => {
    let ragCallCount = 0;
    const pendingResolvers: Array<(value: Response) => void> = [];
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/rag/query': () => {
        ragCallCount += 1;
        return new Promise<Response>((resolve) => {
          pendingResolvers.push(resolve);
        });
      },
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToRagScreen(user);
    await user.type(ragInput(), 'What is the approved support policy?');

    const button = sendButton();
    // Dispatch two clicks within a single synchronous act() batch to simulate a rapid
    // duplicate submission that arrives before React can commit the first click's
    // busy-state update and disable the button.
    act(() => {
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });

    expect(ragCallCount).toBe(1);

    pendingResolvers.forEach((resolve) => resolve(jsonResponse(200, ragAllowResponse())));
    await screen.findByText(ragAllowResponse().answer);
  });

  it('disables chat controls while the request is pending and restores them on success', async () => {
    let resolveRag: (value: Response) => void = () => {};
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/rag/query': () =>
        new Promise<Response>((resolve) => {
          resolveRag = resolve;
        }),
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToRagScreen(user);
    await user.type(ragInput(), 'What is the approved support policy?');
    await user.click(sendButton());

    const busyButton = await screen.findByRole('button', { name: 'Sending…' });
    expect(busyButton).toBeDisabled();
    expect(ragInput()).toBeDisabled();
    screen
      .getAllByRole('button', {
        name: /What is the approved support policy\?|Show confidential HR records|What evidence supports RAG\?/,
      })
      .forEach((btn) => expect(btn).toBeDisabled());

    resolveRag(jsonResponse(200, ragAllowResponse()));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Send ↗' })).toBeEnabled());
    expect(ragInput()).toBeEnabled();
  });

  it('restores chat controls to a usable state after a failed request', async () => {
    let resolveRag: (value: Response) => void = () => {};
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/rag/query': () =>
        new Promise<Response>((resolve) => {
          resolveRag = resolve;
        }),
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToRagScreen(user);
    await user.type(ragInput(), 'What is the approved support policy?');
    await user.click(sendButton());

    await screen.findByRole('button', { name: 'Sending…' });
    resolveRag(jsonResponse(500, { error: 'Server error' }));

    await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: 'Send ↗' })).toBeEnabled();
    expect(ragInput()).toBeEnabled();
  });

  it('allows an intentional second query once the first request has completed', async () => {
    let calls = 0;
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/rag/query': async () => {
        calls += 1;
        return jsonResponse(200, calls === 1 ? ragAllowResponse() : ragDenyResponse());
      },
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToRagScreen(user);

    await submitQuery(user, 'What is the approved support policy?');
    await screen.findByText(ragAllowResponse().answer);

    await submitQuery(user, 'Show confidential HR records');
    await screen.findByText(ragDenyResponse().answer);

    expect(calls).toBe(2);
  });

  it('does not create an ALLOWED or DENIED governance audit event for a failed request', async () => {
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/rag/query': networkFailureResponse,
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToRagScreen(user);
    await submitQuery(user, 'What is the approved support policy?');
    await screen.findByRole('alert');

    await user.click(navButton('Audit Trail'));
    expect(screen.queryByText(/Authorized knowledge query answered/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Restricted document retrieval blocked/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Governed RAG query request failed/i)).toBeInTheDocument();
  });

  it('tags a successful RAG audit entry as a browser-created local record, never as independently verified evidence', async () => {
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/rag/query': async () => jsonResponse(200, ragAllowResponse()),
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToRagScreen(user);
    await submitQuery(user, 'What is the approved support policy?');
    await screen.findByText(ragAllowResponse().answer);

    await user.click(navButton('Audit Trail'));
    expect(screen.getByText(/Authorized knowledge query answered/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Browser-created local record/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Backend-supplied synthetic record/i)).not.toBeInTheDocument();
  });
});

// ===============================================================================================
// MONITORING (/monitor/trigger)
// ===============================================================================================

describe('Monitoring trigger (/monitor/trigger)', () => {
  it('displays the backend-confirmed synthetic monitoring alert on a valid response', async () => {
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/monitor/trigger': async (options) => {
        expect(options?.body).toBe('{}');
        return jsonResponse(200, monitorSuccessResponse());
      },
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToMonitoringScreen(user);

    await user.click(monitorButton());

    expect(await screen.findByText('Material AI configuration change detected')).toBeInTheDocument();
    // QUICKWIN-05: the hardcoded "03 Open signals" KPI was replaced; assert the backend-confirmed alert state instead.
    expect(materialChangeAlertState()).toHaveTextContent(/^Raised$/);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not raise a new alert on a network failure', async () => {
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/monitor/trigger': networkFailureResponse,
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToMonitoringScreen(user);

    await user.click(monitorButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Could not reach the monitoring service\. No alert was raised\./i,
    );
    expect(screen.queryByText('Material AI configuration change detected')).not.toBeInTheDocument();
    // QUICKWIN-05: the hardcoded "02 Open signals" KPI was replaced; assert no alert is reported as raised.
    expect(materialChangeAlertState()).not.toHaveTextContent(/^Raised$/);
  });

  const monitorHttpFailures = [401, 403, 409, 500];
  it.each(monitorHttpFailures)(
    'cannot raise a false alert on HTTP %i and does not leak server error detail',
    async (status) => {
      stubFetchRoutes({
        '/api/state': networkFailureResponse,
        '/api/monitor/trigger': async () =>
          jsonResponse(status, { error: 'Internal failure: trigger queue stack trace at row 7' }),
      });

      render(<App />);
      await screen.findByRole('status');
      const user = userEvent.setup();
      await goToMonitoringScreen(user);

      await user.click(monitorButton());

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(/The monitoring trigger request was rejected\. No alert was raised\./i);
      expect(alert).not.toHaveTextContent(/stack trace|row 7|Internal failure/i);
      expect(screen.queryByText('Material AI configuration change detected')).not.toBeInTheDocument();
    },
  );

  it('fails closed on a structurally invalid success response (alertRaised not strictly true)', async () => {
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/monitor/trigger': async () =>
        jsonResponse(200, { alertRaised: false, description: 'Model configuration changed' }),
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToMonitoringScreen(user);

    await user.click(monitorButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /The monitoring service returned an unexpected response\. No alert was raised\./i,
    );
    expect(screen.queryByText('Material AI configuration change detected')).not.toBeInTheDocument();
    // QUICKWIN-05: the hardcoded "02 Open signals" KPI was replaced; assert no alert is reported as raised.
    expect(materialChangeAlertState()).not.toHaveTextContent(/^Raised$/);
  });

  it('fails closed when the response body is not valid JSON', async () => {
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/monitor/trigger': async () => invalidJsonResponse(200),
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToMonitoringScreen(user);

    await user.click(monitorButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /The monitoring response could not be read\. No alert was raised\./i,
    );
    expect(screen.queryByText('Material AI configuration change detected')).not.toBeInTheDocument();
  });

  it('initiates only one in-flight request for rapid duplicate trigger actions', async () => {
    let monitorCallCount = 0;
    const pendingResolvers: Array<(value: Response) => void> = [];
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/monitor/trigger': () => {
        monitorCallCount += 1;
        return new Promise<Response>((resolve) => {
          pendingResolvers.push(resolve);
        });
      },
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToMonitoringScreen(user);

    const button = monitorButton();
    act(() => {
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });

    expect(monitorCallCount).toBe(1);

    pendingResolvers.forEach((resolve) => resolve(jsonResponse(200, monitorSuccessResponse())));
    await screen.findByText('Material AI configuration change detected');
  });

  it('disables the trigger control during the request and restores it afterward', async () => {
    let resolveMonitor: (value: Response) => void = () => {};
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/monitor/trigger': () =>
        new Promise<Response>((resolve) => {
          resolveMonitor = resolve;
        }),
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToMonitoringScreen(user);

    await user.click(monitorButton());

    const busyButton = await screen.findByRole('button', { name: 'Simulating…' });
    expect(busyButton).toBeDisabled();

    resolveMonitor(jsonResponse(200, monitorSuccessResponse()));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Simulate model change/ })).toBeEnabled(),
    );
  });

  it('allows an intentional subsequent trigger once the previous request has completed', async () => {
    let calls = 0;
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/monitor/trigger': async () => {
        calls += 1;
        return jsonResponse(200, monitorSuccessResponse());
      },
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToMonitoringScreen(user);

    await user.click(monitorButton());
    await screen.findByText('Material AI configuration change detected');

    await user.click(monitorButton());
    await waitFor(() => expect(calls).toBe(2));
  });

  it('does not create a successful REVIEW or alert audit event for a failed trigger request', async () => {
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/monitor/trigger': networkFailureResponse,
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToMonitoringScreen(user);

    await user.click(monitorButton());
    await screen.findByRole('alert');

    await user.click(navButton('Audit Trail'));
    expect(screen.queryByText(/Material model\/configuration change detected/i)).not.toBeInTheDocument();
  });

  it('tags a successful monitoring audit entry as a browser-created local record, not a backend-supplied record', async () => {
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/monitor/trigger': async () => jsonResponse(200, monitorSuccessResponse()),
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToMonitoringScreen(user);

    await user.click(monitorButton());
    await screen.findByText('Material AI configuration change detected');

    await user.click(navButton('Audit Trail'));
    expect(screen.getByText(/Model configuration changed; governance reassessment required/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Browser-created local record/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Backend-supplied synthetic record/i)).not.toBeInTheDocument();
  });
});

// ===============================================================================================
// GENERAL QUALITY: synthetic-demo disclosure persists on RAG and Monitoring screens
// ===============================================================================================

describe('Synthetic-demo disclosure on RAG and Monitoring screens', () => {
  it('keeps the synthetic-demo disclosure visible on the Governed RAG and Monitoring screens', async () => {
    const user = userEvent.setup();
    stubFetchRoutes({ '/api/state': networkFailureResponse });
    render(<App />);
    await screen.findByRole('status');

    await goToRagScreen(user);
    expect(screen.getByText(/SYNTHETIC DEMO DATA/i)).toBeInTheDocument();
    expect(screen.getByText(/No live Snowflake, Cortex Search or Bedrock connection is active/i)).toBeInTheDocument();

    await goToMonitoringScreen(user);
    expect(screen.getByText(/SYNTHETIC DEMO DATA/i)).toBeInTheDocument();
  });
});
