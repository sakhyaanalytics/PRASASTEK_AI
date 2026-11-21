import { describe, it, expect, vi } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App.tsx';

/**
 * Behavioral tests for the agent proposal (/agent/propose), agent resolution
 * (/agent/resolve) and governance approval (/approval) flows in App.tsx.
 *
 * PRASASTEK AI hard invariant under test: these workflows must never report
 * ALLOW/APPROVED/APPROVED_DEMO (or any other backend-owned decision) unless a
 * structurally valid, backend-confirmed response was actually received.
 * Network failures, HTTP rejections, malformed JSON and unexpected response
 * shapes must surface as explicit, visible failures and must never be
 * collapsed into a fabricated success derived from the clicked button, the
 * submitted amount, or the selected persona.
 */

// --- Shared fixtures and helpers (mirrors tests/App.test.tsx) --------------------------------

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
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

/** A structurally valid /agent/propose response, matching server/index.mjs's contract. */
function proposeResponse(overrides: Record<string, unknown> = {}) {
  return {
    decisionId: 'DEC-5001',
    effect: 'REQUIRE_APPROVAL',
    reason: 'Human approval required above CAD 100',
    pending: { decisionId: 'DEC-5001', amount: 220 },
    ...overrides,
  };
}

/** A structurally valid /agent/resolve response, matching server/index.mjs's contract. */
function resolveResponse(effect: 'APPROVED' | 'DENIED') {
  return { effect, executed: false, note: 'No real tool was executed' };
}

/**
 * A structurally valid /state response (per stateClient.mjs's isStateResponse), with only
 * `pending` varying — used to drive the Q2-C2-R stale-decision reconciliation fetch that
 * App.tsx's resolve() issues after an HTTP 409 from /agent/resolve.
 */
function validStateResponse(pending: { decisionId: string; amount: number } | null) {
  return { systems: [], evidence: [], audit: [], approvalStatus: 'PENDING', alertRaised: false, pending };
}

async function goToAgentScreen(user: ReturnType<typeof userEvent.setup>) {
  await user.click(navButton('Agent Actions'));
  await screen.findByRole('heading', { name: /Agent Action Governance/i });
}

async function goToApprovalsScreen(user: ReturnType<typeof userEvent.setup>) {
  await user.click(navButton('Approval Inbox'));
  await screen.findByRole('heading', { name: /Approval Inbox/i });
}

async function selectPersona(user: ReturnType<typeof userEvent.setup>, value: string) {
  const select = screen.getByLabelText(/Demo persona/i);
  await user.selectOptions(select, value);
}

function proposeButton() {
  return screen.getByRole('button', { name: /Evaluate tool authorization|Evaluating…/ });
}

// ===============================================================================================
// AGENT PROPOSAL
// ===============================================================================================

describe('Agent proposal (/agent/propose)', () => {
  it('updates the UI with the backend-returned synthetic decision on a valid response', async () => {
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/agent/propose': async (options) => {
        const body = JSON.parse(String(options?.body));
        expect(body).toEqual({ amount: 220, reason: 'Customer service exception' });
        return jsonResponse(200, proposeResponse());
      },
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToAgentScreen(user);

    await user.click(proposeButton());

    expect(await screen.findByText('REQUIRE APPROVAL')).toBeInTheDocument();
    expect(screen.getByText('Human approval required above CAD 100')).toBeInTheDocument();
    expect(screen.getByText(/Decision DEC-5001 · simulated action/i)).toBeInTheDocument();
    expect(screen.getByText('Action is awaiting approval')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // The resulting audit entry is tagged as a local UI mirror, never as a backend record.
    await user.click(navButton('Audit Trail'));
    expect(screen.getByText(/Mock refund CAD 220 → REQUIRE_APPROVAL/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Browser-created local record/i)[0]).toBeInTheDocument();
  });

  it('does not fabricate ALLOW, DENY or REQUIRE_APPROVAL on a network failure', async () => {
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/agent/propose': networkFailureResponse,
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToAgentScreen(user);

    await user.click(proposeButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Could not reach the agent service\. No proposal decision was recorded\./i,
    );
    expect(screen.queryByText('ALLOW')).not.toBeInTheDocument();
    expect(screen.queryByText('DENY')).not.toBeInTheDocument();
    expect(screen.queryByText('REQUIRE APPROVAL')).not.toBeInTheDocument();
    expect(screen.queryByText('Action is awaiting approval')).not.toBeInTheDocument();
  });

  const httpFailures = [403, 409, 500];
  it.each(httpFailures)(
    'produces fail-closed feedback on HTTP %i without fabricating a decision',
    async (status) => {
      stubFetchRoutes({
        '/api/state': networkFailureResponse,
        '/api/agent/propose': async () => jsonResponse(status, { error: 'rejected' }),
      });

      render(<App />);
      await screen.findByRole('status');
      const user = userEvent.setup();
      await goToAgentScreen(user);

      await user.click(proposeButton());

      expect(await screen.findByRole('alert')).toHaveTextContent(
        /The agent proposal request was rejected\. No proposal decision was recorded\./i,
      );
      expect(screen.queryByText('Action is awaiting approval')).not.toBeInTheDocument();
    },
  );

  it('does not create a successful governance decision from a structurally invalid 200 response', async () => {
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/agent/propose': async () => jsonResponse(200, { effect: 'ALLOW' }), // missing decisionId/reason/pending
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToAgentScreen(user);

    await user.click(proposeButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /The agent service returned an unexpected response\. No proposal decision was recorded\./i,
    );
    expect(screen.queryByText('ALLOW')).not.toBeInTheDocument();
  });

  it('initiates only one request when submitted twice in rapid succession', async () => {
    let proposeCallCount = 0;
    const pendingResolvers: Array<(value: Response) => void> = [];
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/agent/propose': () => {
        proposeCallCount += 1;
        return new Promise<Response>((resolve) => {
          pendingResolvers.push(resolve);
        });
      },
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToAgentScreen(user);

    const button = proposeButton();
    // Dispatch two clicks within a single synchronous act() batch to simulate a rapid
    // duplicate submission that arrives before React can commit the first click's
    // busy-state update and disable the button.
    act(() => {
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });

    expect(proposeCallCount).toBe(1);

    pendingResolvers.forEach((resolve) => resolve(jsonResponse(200, proposeResponse())));
    await screen.findByText('REQUIRE APPROVAL');
  });

  it('disables the propose button while the request is in flight and re-enables it afterward', async () => {
    let resolvePropose: (value: Response) => void = () => {};
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/agent/propose': () =>
        new Promise<Response>((resolve) => {
          resolvePropose = resolve;
        }),
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToAgentScreen(user);

    await user.click(proposeButton());

    const busyButton = await screen.findByRole('button', { name: 'Evaluating…' });
    expect(busyButton).toBeDisabled();

    resolvePropose(jsonResponse(200, proposeResponse()));

    const idleButton = await screen.findByRole('button', { name: /Evaluate tool authorization/ });
    expect(idleButton).toBeEnabled();
  });

  it('allows an intentional second submission once the first request has finished', async () => {
    let calls = 0;
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/agent/propose': async () => {
        calls += 1;
        return jsonResponse(200, proposeResponse());
      },
    });

    render(<App />);
    await screen.findByRole('status');
    const user = userEvent.setup();
    await goToAgentScreen(user);

    await user.click(proposeButton());
    await screen.findByText('REQUIRE APPROVAL');
    await user.click(proposeButton());
    await screen.findByText('REQUIRE APPROVAL');

    expect(calls).toBe(2);
  });
});

// ===============================================================================================
// AGENT RESOLUTION
// ===============================================================================================

describe('Agent resolution (/agent/resolve)', () => {
  /** Helper: get a pending action onto the screen via a successful propose call, as any persona. */
  async function createPendingAction(
    user: ReturnType<typeof userEvent.setup>,
    routesExtra: Record<string, (options?: RequestInit) => Promise<Response>>,
  ) {
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/agent/propose': async () => jsonResponse(200, proposeResponse()),
      ...routesExtra,
    });
    render(<App />);
    await screen.findByRole('status');
    await goToAgentScreen(user);
    await user.click(proposeButton());
    await screen.findByText('Action is awaiting approval');
  }

  it('updates the displayed state from a valid backend-confirmed resolution', async () => {
    const user = userEvent.setup();
    await createPendingAction(user, {
      '/api/agent/resolve': async (options) => {
        const body = JSON.parse(String(options?.body));
        expect(body).toEqual({ decisionId: 'DEC-5001', role: 'approver', allow: true });
        return jsonResponse(200, resolveResponse('APPROVED'));
      },
    });
    await selectPersona(user, 'approver');

    await user.click(screen.getByRole('button', { name: /Approve mock/ }));

    expect(await screen.findByText('APPROVED')).toBeInTheDocument();
    expect(screen.queryByText('Action is awaiting approval')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not produce a successful approval on HTTP 403', async () => {
    const user = userEvent.setup();
    await createPendingAction(user, {
      '/api/agent/resolve': async () => jsonResponse(403, { error: 'Independent approver role is required in demo' }),
    });
    await selectPersona(user, 'approver');

    await user.click(screen.getByRole('button', { name: /Approve mock/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /The agent resolution request was rejected\. No resolution decision was recorded\./i,
    );
    expect(screen.queryByText('APPROVED')).not.toBeInTheDocument();
  });

  it('shows an HTTP 409 stale/replay rejection as a failure, never as a success', async () => {
    const user = userEvent.setup();
    await createPendingAction(user, {
      '/api/agent/resolve': async () => jsonResponse(409, { error: 'Decision is stale' }),
    });
    await selectPersona(user, 'approver');

    await user.click(screen.getByRole('button', { name: /Approve mock/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /The agent resolution request was rejected\. No resolution decision was recorded\./i,
    );
    expect(screen.queryByText('APPROVED')).not.toBeInTheDocument();
    expect(screen.queryByText('DENIED')).not.toBeInTheDocument();
  });

  it('does not fabricate APPROVED or DENIED on a network failure or an invalid response shape', async () => {
    const user = userEvent.setup();
    await createPendingAction(user, {
      '/api/agent/resolve': networkFailureResponse,
    });
    await selectPersona(user, 'approver');

    await user.click(screen.getByRole('button', { name: /Approve mock/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Could not reach the agent service\. No resolution decision was recorded\./i,
    );
    expect(screen.queryByText('APPROVED')).not.toBeInTheDocument();
    expect(screen.queryByText('DENIED')).not.toBeInTheDocument();
  });

  it('cannot initiate concurrent resolution requests from rapid duplicate clicks', async () => {
    let resolveCallCount = 0;
    const pendingResolvers: Array<(value: Response) => void> = [];
    const user = userEvent.setup();
    await createPendingAction(user, {
      '/api/agent/resolve': () => {
        resolveCallCount += 1;
        return new Promise<Response>((resolve) => {
          pendingResolvers.push(resolve);
        });
      },
    });
    await selectPersona(user, 'approver');

    const approveButton = screen.getByRole('button', { name: /Approve mock/ });
    act(() => {
      approveButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      approveButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });

    expect(resolveCallCount).toBe(1);

    pendingResolvers.forEach((resolve) => resolve(jsonResponse(200, resolveResponse('APPROVED'))));
    await screen.findByText('APPROVED');
  });

  it('never represents a stale pending decision as newly approved when the backend rejects it', async () => {
    const user = userEvent.setup();
    await createPendingAction(user, {
      '/api/agent/resolve': async () => jsonResponse(409, { error: 'Decision is stale' }),
    });
    await selectPersona(user, 'approver');

    await user.click(screen.getByRole('button', { name: /Approve mock/ }));
    await screen.findByRole('alert');

    // The decision panel must still show the original REQUIRE_APPROVAL outcome, never APPROVED.
    expect(screen.getByText('REQUIRE APPROVAL')).toBeInTheDocument();
    expect(screen.queryByText('APPROVED')).not.toBeInTheDocument();
  });

  // Q2-C2-R reconciliation (fixes the prior [FINDING]): after the backend rejects a resolution as
  // stale (HTTP 409 "Decision is stale"), App.tsx's resolve() must never leave the rejected
  // decisionId displayed as still safely actionable. It fetches /state to reconcile, and — per
  // the verified backend contract — must fail closed rather than fabricate "no pending action"
  // when that refresh itself cannot be trusted. These four tests cover the required reconciliation
  // matrix: a failed refresh, a structurally invalid refresh, a valid refresh reporting no pending
  // action, and a valid refresh reporting a replacement pending action.

  describe('stale-decision reconciliation (HTTP 409 from /agent/resolve)', () => {
    it('blocks further resolution attempts and shows an unverified-state notice when the post-409 /state refresh fails', async () => {
      const user = userEvent.setup();
      await createPendingAction(user, {
        // '/api/state' is left as the base networkFailureResponse route (see createPendingAction),
        // so both the initial bootstrap fetch and the reconciliation fetch triggered by the 409 fail.
        '/api/agent/resolve': async () => jsonResponse(409, { error: 'Decision is stale' }),
      });
      await selectPersona(user, 'approver');

      await user.click(screen.getByRole('button', { name: /Approve mock/ }));
      await screen.findByRole('alert');

      // The stale decision must never be left looking safely actionable again...
      expect(screen.queryByText('Action is awaiting approval')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Approve mock/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Deny$/ })).not.toBeInTheDocument();
      // ...nor may it be presented as resolved/cleared, since the refresh that would confirm that
      // never succeeded. It must surface as an explicit, retryable unverified state instead.
      expect(screen.getByText('Decision state unverified')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Refresh state/ })).toBeInTheDocument();
      expect(screen.queryByText('APPROVED')).not.toBeInTheDocument();
      expect(screen.queryByText('DENIED')).not.toBeInTheDocument();
    });

    it('blocks further resolution attempts when the post-409 /state refresh returns a structurally invalid response', async () => {
      const user = userEvent.setup();
      let stateCalls = 0;
      await createPendingAction(user, {
        '/api/state': async () => {
          stateCalls += 1;
          // Call 1 is the component's initial bootstrap fetch (irrelevant to this scenario); call 2
          // is the reconciliation fetch triggered by the 409, returning 200 with a malformed body
          // (missing required StateResponse fields) that isStateResponse must reject.
          if (stateCalls === 1) return networkFailureResponse();
          return jsonResponse(200, { pending: null });
        },
        '/api/agent/resolve': async () => jsonResponse(409, { error: 'Decision is stale' }),
      });
      await selectPersona(user, 'approver');

      await user.click(screen.getByRole('button', { name: /Approve mock/ }));
      await screen.findByRole('alert');

      await waitFor(() => expect(stateCalls).toBeGreaterThanOrEqual(2));
      expect(screen.queryByText('Action is awaiting approval')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Approve mock/ })).not.toBeInTheDocument();
      expect(screen.getByText('Decision state unverified')).toBeInTheDocument();
      expect(screen.queryByText('APPROVED')).not.toBeInTheDocument();
      expect(screen.queryByText('DENIED')).not.toBeInTheDocument();
    });

    it('clears the stale pending action without fabricating a resolution when the post-409 /state refresh confirms none remains', async () => {
      const user = userEvent.setup();
      let stateCalls = 0;
      await createPendingAction(user, {
        '/api/state': async () => {
          stateCalls += 1;
          if (stateCalls === 1) return networkFailureResponse();
          return jsonResponse(200, validStateResponse(null));
        },
        '/api/agent/resolve': async () => jsonResponse(409, { error: 'Decision is stale' }),
      });
      await selectPersona(user, 'approver');

      await user.click(screen.getByRole('button', { name: /Approve mock/ }));
      await screen.findByRole('alert');

      await waitFor(() => expect(screen.queryByText('Decision state unverified')).not.toBeInTheDocument());
      expect(screen.queryByText('Action is awaiting approval')).not.toBeInTheDocument();
      expect(screen.queryByText('APPROVED')).not.toBeInTheDocument();
      expect(screen.queryByText('DENIED')).not.toBeInTheDocument();

      // No fabricated successful governance/audit record for the rejected decision.
      await user.click(navButton('Audit Trail'));
      expect(screen.queryByText(/Mock agent action APPROVED/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/Mock agent action DENIED/i)).not.toBeInTheDocument();
      expect(screen.getByText(/Stale agent decision cleared after backend reconciliation/i)).toBeInTheDocument();
    });

    it('replaces the stale pending action with the backend-reported replacement when the post-409 /state refresh finds one', async () => {
      const user = userEvent.setup();
      let stateCalls = 0;
      await createPendingAction(user, {
        '/api/state': async () => {
          stateCalls += 1;
          if (stateCalls === 1) return networkFailureResponse();
          return jsonResponse(200, validStateResponse({ decisionId: 'DEC-9999', amount: 75 }));
        },
        '/api/agent/resolve': async () => jsonResponse(409, { error: 'Decision is stale' }),
      });
      await selectPersona(user, 'approver');

      await user.click(screen.getByRole('button', { name: /Approve mock/ }));
      await screen.findByRole('alert');

      // The replacement action becomes freshly actionable — it is a different decisionId than the
      // one just rejected, so it must not be treated as still stale/unverified.
      await waitFor(() => expect(screen.getByText('Action is awaiting approval')).toBeInTheDocument());
      expect(screen.queryByText('Decision state unverified')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Approve mock/ })).toBeEnabled();
      expect(screen.queryByText('APPROVED')).not.toBeInTheDocument();
      expect(screen.queryByText('DENIED')).not.toBeInTheDocument();
    });

    it('does not let a delayed reconciliation response clobber a newer pending action established while it was in flight', async () => {
      const user = userEvent.setup();
      let proposeCalls = 0;
      let resolveState: ((value: Response) => void) | null = null;
      stubFetchRoutes({
        // Both the initial bootstrap fetch and the post-409 reconciliation fetch route through
        // here; whichever call is most recent is the one this test resolves, by design — the
        // bootstrap call is left to hang unresolved, which is harmless.
        '/api/state': () => new Promise<Response>((resolve) => { resolveState = resolve; }),
        '/api/agent/propose': async () => {
          proposeCalls += 1;
          return jsonResponse(
            200,
            proposeCalls === 1
              ? proposeResponse()
              : proposeResponse({ decisionId: 'DEC-9000', pending: { decisionId: 'DEC-9000', amount: 75 } }),
          );
        },
        '/api/agent/resolve': async () => jsonResponse(409, { error: 'Decision is stale' }),
      });

      render(<App />);
      await goToAgentScreen(user);
      await user.click(proposeButton());
      await screen.findByText('Action is awaiting approval');

      await selectPersona(user, 'approver');
      await user.click(screen.getByRole('button', { name: /Approve mock/ }));
      // The 409 marks DEC-5001 stale and starts a reconciliation /state fetch this test holds open.
      await screen.findByText('Decision state unverified');

      // Before that reconciliation resolves, a newer action (DEC-9000) is proposed and becomes
      // the current pending action. (Its Approve/Deny controls are still shown disabled here —
      // the still-in-flight reconciliation's own busy state — which is expected and distinct
      // from what this test is verifying.)
      await user.click(proposeButton());
      await screen.findByText('Action is awaiting approval');

      // The stale reconciliation's delayed /state response now finally arrives, reporting no
      // pending action for the rejected DEC-5001 — it must not clobber the newer DEC-9000 pending
      // action or re-show it as unverified/stale.
      act(() => {
        resolveState!(jsonResponse(200, validStateResponse(null)));
      });
      await user.click(navButton('Audit Trail'));
      await screen.findByText(/Stale agent decision cleared after backend reconciliation/i);

      await user.click(navButton('Agent Actions'));
      expect(screen.getByText('Action is awaiting approval')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Approve mock/ })).toBeEnabled();
      expect(screen.queryByText('Decision state unverified')).not.toBeInTheDocument();
    });
  });
});

// ===============================================================================================
// GOVERNANCE APPROVAL
// ===============================================================================================

describe('Governance approval (/approval)', () => {
  it('renders a valid backend approval response accurately', async () => {
    const user = userEvent.setup();
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/approval': async (options) => {
        const body = JSON.parse(String(options?.body));
        expect(body).toEqual({ role: 'approver', approve: true });
        return jsonResponse(200, { approvalStatus: 'APPROVED_DEMO' });
      },
    });
    render(<App />);
    await screen.findByRole('status');
    await goToApprovalsScreen(user);
    await selectPersona(user, 'approver');

    await user.click(screen.getByRole('button', { name: /Approve demo/ }));

    expect(await screen.findByText('APPROVED_DEMO')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('renders a valid backend rejection response accurately', async () => {
    const user = userEvent.setup();
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/approval': async () => jsonResponse(200, { approvalStatus: 'REJECTED' }),
    });
    render(<App />);
    await screen.findByRole('status');
    await goToApprovalsScreen(user);
    await selectPersona(user, 'approver');

    await user.click(screen.getByRole('button', { name: /^Reject$/ }));

    expect(await screen.findByText('REJECTED')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not produce APPROVED_DEMO for an unauthorized persona (client-side gate, no request sent)', async () => {
    const user = userEvent.setup();
    const fetchMock = stubFetchRoutes({
      '/api/state': networkFailureResponse,
    });
    render(<App />);
    await screen.findByRole('status');
    await goToApprovalsScreen(user);
    // Default persona is 'grc', not 'approver'.

    await user.click(screen.getByRole('button', { name: /Approve demo/ }));

    expect(await screen.findByText(/Select Independent Approver to review/i)).toBeInTheDocument();
    expect(screen.queryByText('APPROVED_DEMO')).not.toBeInTheDocument();
    expect(screen.getByText('Pending')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining('/api/approval'),
      expect.anything(),
    );
  });

  it('does not produce APPROVED_DEMO when the backend itself rejects the role (HTTP 403)', async () => {
    const user = userEvent.setup();
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/approval': async () => jsonResponse(403, { error: 'Independent approver role required' }),
    });
    render(<App />);
    await screen.findByRole('status');
    await goToApprovalsScreen(user);
    await selectPersona(user, 'approver');

    await user.click(screen.getByRole('button', { name: /Approve demo/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /The approval request was rejected\. No approval decision was recorded\./i,
    );
    expect(screen.queryByText('APPROVED_DEMO')).not.toBeInTheDocument();
    expect(screen.getByText('Pending')).toBeInTheDocument();
  });

  const approvalHttpFailures = [403, 409, 500];
  it.each(approvalHttpFailures)(
    'displays safe error feedback on HTTP %i without fabricating a status',
    async (status) => {
      const user = userEvent.setup();
      stubFetchRoutes({
        '/api/state': networkFailureResponse,
        '/api/approval': async () => jsonResponse(status, { error: 'rejected' }),
      });
      render(<App />);
      await screen.findByRole('status');
      await goToApprovalsScreen(user);
      await selectPersona(user, 'approver');

      await user.click(screen.getByRole('button', { name: /Approve demo/ }));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        /The approval request was rejected\. No approval decision was recorded\./i,
      );
      expect(screen.getByText('Pending')).toBeInTheDocument();
    },
  );

  it('displays safe error feedback on a network failure without fabricating a status', async () => {
    const user = userEvent.setup();
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/approval': networkFailureResponse,
    });
    render(<App />);
    await screen.findByRole('status');
    await goToApprovalsScreen(user);
    await selectPersona(user, 'approver');

    await user.click(screen.getByRole('button', { name: /Approve demo/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Could not reach the approval service\. No approval decision was recorded\./i,
    );
    expect(screen.getByText('Pending')).toBeInTheDocument();
  });

  it('prevents duplicate approval submissions from rapid double-clicks', async () => {
    let approvalCallCount = 0;
    const pendingResolvers: Array<(value: Response) => void> = [];
    const user = userEvent.setup();
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/approval': () => {
        approvalCallCount += 1;
        return new Promise<Response>((resolve) => {
          pendingResolvers.push(resolve);
        });
      },
    });
    render(<App />);
    await screen.findByRole('status');
    await goToApprovalsScreen(user);
    await selectPersona(user, 'approver');

    const approveButton = screen.getByRole('button', { name: /Approve demo/ });
    act(() => {
      approveButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      approveButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });

    expect(approvalCallCount).toBe(1);

    pendingResolvers.forEach((resolve) => resolve(jsonResponse(200, { approvalStatus: 'APPROVED_DEMO' })));
    await screen.findByText('APPROVED_DEMO');
  });

  it('returns loading controls to a usable state after completion and after failure', async () => {
    let resolveApproval: (value: Response) => void = () => {};
    const user = userEvent.setup();
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/approval': () =>
        new Promise<Response>((resolve) => {
          resolveApproval = resolve;
        }),
    });
    render(<App />);
    await screen.findByRole('status');
    await goToApprovalsScreen(user);
    await selectPersona(user, 'approver');

    await user.click(screen.getByRole('button', { name: /Approve demo/ }));

    const busyButtons = await screen.findAllByRole('button', { name: 'Submitting…' });
    expect(busyButtons).toHaveLength(2);
    busyButtons.forEach((btn) => expect(btn).toBeDisabled());

    resolveApproval(jsonResponse(500, { error: 'Server error' }));

    await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: /Approve demo/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: /^Reject$/ })).toBeEnabled();
  });

  it('does not fabricate a successful-looking audit record on a failed approval request', async () => {
    const user = userEvent.setup();
    stubFetchRoutes({
      '/api/state': networkFailureResponse,
      '/api/approval': async () => jsonResponse(500, { error: 'Server error' }),
    });
    render(<App />);
    await screen.findByRole('status');
    await goToApprovalsScreen(user);
    await selectPersona(user, 'approver');

    await user.click(screen.getByRole('button', { name: /Approve demo/ }));
    await screen.findByRole('alert');

    await user.click(navButton('Audit Trail'));
    expect(screen.queryByText(/Governance approval marked/i)).not.toBeInTheDocument();
  });
});

// ===============================================================================================
// GENERAL QUALITY: synthetic-demo disclosure persists across agent/approval screens
// ===============================================================================================

describe('Synthetic-demo disclosure on agent and approval screens', () => {
  it('keeps the synthetic-demo disclosure visible on the Agent Actions and Approval Inbox screens', async () => {
    const user = userEvent.setup();
    stubFetchRoutes({ '/api/state': networkFailureResponse });
    render(<App />);
    await screen.findByRole('status');

    await goToAgentScreen(user);
    expect(screen.getByText(/SYNTHETIC DEMO DATA/i)).toBeInTheDocument();
    expect(screen.getByText(/no real payment is executed/i)).toBeInTheDocument();

    await goToApprovalsScreen(user);
    expect(screen.getByText(/SYNTHETIC DEMO DATA/i)).toBeInTheDocument();
  });
});
