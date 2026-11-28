import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import App from '../src/App.tsx';

function mockStateResponse() {
  const body = {
    systems: [],
    evidence: [],
    audit: [],
    approvalStatus: 'PENDING',
    alertRaised: false,
    pending: null,
  };
  return {
    ok: true,
    status: 200,
    json: async () => body,
  } as Response;
}

describe('App smoke test', () => {
  it('renders the initial screen with a synthetic-demo disclosure and supports navigation', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockStateResponse()));

    render(<App />);

    expect(await screen.findByText(/SYNTHETIC DEMO DATA/i)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /Enterprise AI, confidently governed/i }),
    ).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /AI Registry/i }));

    expect(
      await screen.findByRole('heading', { name: /AI Systems Registry/i }),
    ).toBeInTheDocument();
  });
});

// --- Shared fixtures and helpers for the behavioral suites below ---------------------------

/** A structurally valid /state response body, matching server/index.mjs's contract. */
function buildStateBody(overrides: Record<string, unknown> = {}) {
  return {
    systems: [
      {
        id: 'AI-001',
        name: 'Customer Support RAG',
        purpose: 'Knowledge-grounded support answers',
        owner: 'Maya Chen',
        type: 'RAG Application',
        model: 'Claude via Bedrock',
        risk: 'Medium',
        status: 'Approved',
        evidence: 100,
      },
    ],
    evidence: [
      {
        id: 'EV-102',
        name: 'Customer Support Model Card',
        system: 'AI-001',
        control: 'AI-DOC-01',
        status: 'Verified',
        type: 'PDF',
      },
    ],
    audit: [
      {
        id: 'EVT-4001',
        type: 'AUTHZ',
        description: 'Restricted knowledge-source access denied',
        outcome: 'DENIED',
        at: new Date().toISOString(),
      },
    ],
    approvalStatus: 'PENDING',
    alertRaised: false,
    pending: null,
    ...overrides,
  };
}

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

/** A valid /risk/evaluate response body, matching server/index.mjs's contract. */
function riskResponse(decision: string) {
  return {
    systemId: 'AI-001',
    legalGate: 'CLEARED_FOR_DEMO',
    controlGate: 'PASSED',
    authorizationGate: 'APPROVED_DEMO',
    decision,
    policyVersion: 'demo-v1',
  };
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

describe('Inventory initialization from /state', () => {
  it('identifies the inventory as API-sourced when /state succeeds with a valid payload', async () => {
    stubFetchRoutes({
      '/api/state': async () => jsonResponse(200, buildStateBody()),
    });

    render(<App />);

    expect(await screen.findByRole('status')).toHaveTextContent(
      /Connected to backend\. Displaying API-sourced synthetic inventory\./i,
    );

    const user = userEvent.setup();
    await user.click(navButton('AI Registry'));
    expect(await screen.findByText(/from the local synthetic demo API/i)).toBeInTheDocument();
  });

  it('keeps the local synthetic inventory visible and surfaces a failure notice when the backend is unavailable, without claiming backend confirmation', async () => {
    stubFetchRoutes({
      '/api/state': async () => {
        throw new TypeError('Failed to fetch');
      },
    });

    render(<App />);

    expect(await screen.findByRole('status')).toHaveTextContent(
      /Backend unavailable or request failed\. Displaying local synthetic demonstration data\./i,
    );
    // Local synthetic inventory (hardcoded SYSTEMS) remains visible.
    expect(screen.getByText('Customer Support RAG')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(navButton('AI Registry'));
    expect(
      await screen.findByText(/browser fallback inventory \(backend data unavailable\)/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/from the local synthetic demo API/i)).not.toBeInTheDocument();
  });

  it('falls back to the browser inventory when /state returns a structurally invalid payload', async () => {
    stubFetchRoutes({
      '/api/state': async () =>
        jsonResponse(200, {
          systems: 'not-an-array',
          evidence: [],
          audit: [],
          approvalStatus: 'PENDING',
          alertRaised: false,
          pending: null,
        }),
    });

    render(<App />);

    expect(await screen.findByRole('status')).toHaveTextContent(
      /Backend responded with an unexpected data shape\. Displaying local synthetic demonstration data\./i,
    );

    const user = userEvent.setup();
    await user.click(navButton('AI Registry'));
    expect(
      await screen.findByText(/browser fallback inventory \(backend data unavailable\)/i),
    ).toBeInTheDocument();
  });

  // The fallback wording must describe browser fallback generically rather than asserting a
  // specific failure cause (e.g. "unreachable") that was never established — an HTTP rejection
  // and an invalid-JSON body both reach the backend, unlike a network failure.
  const fallbackCauses: Array<{ label: string; respond: () => Promise<Response> }> = [
    { label: 'HTTP rejection', respond: async () => jsonResponse(500, { error: 'Server error' }) },
    {
      label: 'invalid JSON body',
      respond: async () =>
        ({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token'); } }) as unknown as Response,
    },
  ];

  it.each(fallbackCauses)(
    'describes the browser fallback inventory without claiming a specific unestablished cause on $label',
    async ({ respond }) => {
      stubFetchRoutes({ '/api/state': respond });

      render(<App />);
      await screen.findByRole('status');

      const user = userEvent.setup();
      await user.click(navButton('AI Registry'));
      expect(
        await screen.findByText(/browser fallback inventory \(backend data unavailable\)/i),
      ).toBeInTheDocument();
      expect(screen.queryByText(/unreachable/i)).not.toBeInTheDocument();
    },
  );
});

describe('Navigation', () => {
  it('navigates across all nine screens, preserves application state, and keeps the synthetic-demo disclosure visible throughout', async () => {
    stubFetchRoutes({
      '/api/state': async () => {
        throw new TypeError('Failed to fetch');
      },
    });

    render(<App />);
    await screen.findByRole('status');

    const user = userEvent.setup();

    // Seed some page-local state before navigating away from it.
    await user.click(navButton('AI Registry'));
    const search = await screen.findByRole('textbox', { name: /search registered ai systems/i });
    await user.type(search, 'RAG');
    expect(search).toHaveValue('RAG');

    const screens: Array<[string, string]> = [
      ['Overview', 'Enterprise AI, confidently governed'],
      ['AI Registry', 'AI Systems Registry'],
      ['Risk & Controls', 'Three independent governance gates'],
      ['Evidence Vault', 'Evidence Vault'],
      ['Approval Inbox', 'Approval Inbox'],
      ['Governed RAG', 'Governed RAG Assistant'],
      ['Agent Actions', 'Agent Action Governance'],
      ['Monitoring', 'Monitoring & Alerts'],
      ['Audit Trail', 'Audit Trail'],
    ];

    for (const [navLabel, heading] of screens) {
      await user.click(navButton(navLabel));
      expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
      expect(screen.getByText(/SYNTHETIC DEMO DATA/i)).toBeInTheDocument();
    }

    // Returning to the Registry screen after a full tour confirms navigation did not reset state.
    await user.click(navButton('AI Registry'));
    expect(
      screen.getByRole('textbox', { name: /search registered ai systems/i }),
    ).toHaveValue('RAG');
  });
});

describe('React Strict Mode initialization', () => {
  it('does not let a stale /state response overwrite state after effect cleanup', async () => {
    const resolvers: Array<(value: Response) => void> = [];
    const fetchMock = vi.fn((url: string) => {
      if (url !== '/api/state') throw new Error('Unexpected fetch call to ' + url);
      return new Promise<Response>((resolve) => {
        resolvers.push(resolve);
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <StrictMode>
        <App />
      </StrictMode>,
    );

    await waitFor(() => expect(resolvers.length).toBeGreaterThanOrEqual(1));

    const staleBody = buildStateBody({
      systems: [
        { id: 'AI-999', name: 'Stale System', purpose: 'p', owner: 'o', type: 't', model: 'm', risk: 'Low', status: 'Approved', evidence: 1 },
      ],
    });
    const finalBody = buildStateBody({
      systems: [
        { id: 'AI-001', name: 'Final System', purpose: 'p', owner: 'o', type: 't', model: 'm', risk: 'Low', status: 'Approved', evidence: 1 },
      ],
    });

    if (resolvers.length >= 2) {
      // Resolve the most recently mounted (current) effect instance first with the
      // authoritative payload, then resolve the earlier, already-cleaned-up instance.
      resolvers[resolvers.length - 1](jsonResponse(200, finalBody));
      await screen.findByText('Final System');
      resolvers[0](jsonResponse(200, staleBody));
    } else {
      resolvers[0](jsonResponse(200, finalBody));
      await screen.findByText('Final System');
    }

    // Give a stale resolution a chance to (incorrectly) flush before asserting.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByText('Final System')).toBeInTheDocument();
    expect(screen.queryByText('Stale System')).not.toBeInTheDocument();
  });
});

describe('Risk assessment', () => {
  it('records a risk decision from a valid backend response with no error surfaced', async () => {
    stubFetchRoutes({
      '/api/state': async () => {
        throw new TypeError('Failed to fetch');
      },
      '/api/risk/evaluate': async (options) => {
        const body = JSON.parse(String(options?.body));
        expect(body.systemId).toBe('AI-001');
        return jsonResponse(200, riskResponse('APPROVED'));
      },
    });

    render(<App />);
    await screen.findByRole('status');

    const user = userEvent.setup();
    await user.click(screen.getAllByRole('button', { name: /^Assess risk for / })[0]);

    expect(
      await screen.findByRole('heading', { name: /Three independent governance gates/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // QUICKWIN-03: the backend-confirmed decision is announced once, by the persistent
    // role="status" confirmation on Risk & Controls; the redundant toast was removed.
    const confirmation = (await screen.findByText(/Assessment recorded for/)).closest('[role="status"]');
    expect(confirmation).toHaveTextContent(/AI-001\): APPROVED/);
    expect(screen.queryByText(/synthetic backend decision/i)).not.toBeInTheDocument();
    expect(document.querySelector('.cc-toast')).toBeNull();
  });

  const failureScenarios: Array<{
    label: string;
    respond: () => Promise<Response>;
    expectedMessage: RegExp;
  }> = [
    {
      label: 'network failure',
      respond: async () => {
        throw new TypeError('Failed to fetch');
      },
      expectedMessage: /Could not reach the risk assessment service\. No risk decision was recorded\./i,
    },
    {
      label: 'HTTP 403',
      respond: async () => jsonResponse(403, { error: 'Forbidden' }),
      expectedMessage: /The risk assessment request was rejected\. No risk decision was recorded\./i,
    },
    {
      label: 'HTTP 409',
      respond: async () => jsonResponse(409, { error: 'Conflict' }),
      expectedMessage: /The risk assessment request was rejected\. No risk decision was recorded\./i,
    },
    {
      label: 'HTTP 500',
      respond: async () => jsonResponse(500, { error: 'Server error' }),
      expectedMessage: /The risk assessment request was rejected\. No risk decision was recorded\./i,
    },
    {
      label: 'invalid response data',
      respond: async () => jsonResponse(200, { unexpected: true }),
      expectedMessage: /The risk service returned an unexpected response\. No risk decision was recorded\./i,
    },
  ];

  it.each(failureScenarios)(
    'fails closed on $label without fabricating a backend-confirmed decision',
    async ({ respond, expectedMessage }) => {
      stubFetchRoutes({
        '/api/state': async () => {
          throw new TypeError('Failed to fetch');
        },
        '/api/risk/evaluate': respond,
      });

      render(<App />);
      await screen.findByRole('status');

      const user = userEvent.setup();
      await user.click(screen.getAllByRole('button', { name: /^Assess risk for / })[0]);

      expect(await screen.findByRole('alert')).toHaveTextContent(expectedMessage);
      expect(screen.queryByText(/synthetic backend decision/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/Assessment recorded for/)).not.toBeInTheDocument();
    },
  );

  it('disables risk buttons during an in-flight request and restores them afterward', async () => {
    let resolveRisk: (value: Response) => void = () => {};
    stubFetchRoutes({
      '/api/state': async () => {
        throw new TypeError('Failed to fetch');
      },
      '/api/risk/evaluate': () =>
        new Promise<Response>((resolve) => {
          resolveRisk = resolve;
        }),
    });

    render(<App />);
    await screen.findByRole('status');

    const user = userEvent.setup();
    const reviewButtons = screen.getAllByRole('button', { name: /^Assess risk for / });
    await user.click(reviewButtons[0]);

    expect(await screen.findByRole('button', { name: /Assessing…/ })).toBeDisabled();
    screen
      .getAllByRole('button', { name: /^Assess risk for |Assessing…/ })
      .forEach((btn) => expect(btn).toBeDisabled());

    resolveRisk(jsonResponse(200, riskResponse('APPROVED')));

    const rerunButton = await screen.findByRole('button', { name: 'Re-run deterministic assessment' });
    await waitFor(() => expect(rerunButton).toBeEnabled());
  });

  it('does not trigger concurrent risk evaluations from rapid duplicate submissions', async () => {
    let riskCallCount = 0;
    const pendingResolvers: Array<(value: Response) => void> = [];
    stubFetchRoutes({
      '/api/state': async () => {
        throw new TypeError('Failed to fetch');
      },
      '/api/risk/evaluate': () => {
        riskCallCount += 1;
        return new Promise<Response>((resolve) => {
          pendingResolvers.push(resolve);
        });
      },
    });

    render(<App />);
    await screen.findByRole('status');

    const reviewButton = screen.getAllByRole('button', { name: /^Assess risk for / })[0];

    // Dispatch two clicks within a single synchronous act() batch to simulate a rapid
    // duplicate submission that arrives before React can commit the first click's
    // busy-state update and disable the button.
    act(() => {
      reviewButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      reviewButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });

    expect(riskCallCount).toBe(1);

    pendingResolvers.forEach((resolve) => resolve(jsonResponse(200, riskResponse('APPROVED'))));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Re-run deterministic assessment' })).toBeEnabled(),
    );
  });
});

describe('Toast notifications (cc-toast)', () => {
  it('announces a toast as a polite status live region when no visible alert already carries the message', async () => {
    stubFetchRoutes({
      '/api/state': async () => {
        throw new TypeError('Failed to fetch');
      },
    });
    render(<App />);
    await screen.findByRole('status');

    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText(/Demo persona/i), 'approver');

    const toast = await screen.findByText(/Now viewing as Independent Approver/i);
    expect(toast).toHaveAttribute('role', 'status');
  });

  it('does not double-announce a toast message already carried by a visible role="alert" region', async () => {
    stubFetchRoutes({
      '/api/state': async () => {
        throw new TypeError('Failed to fetch');
      },
      '/api/agent/propose': async () => {
        throw new TypeError('Failed to fetch');
      },
    });
    render(<App />);
    await screen.findByRole('status');

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Agent Actions/ }));
    await screen.findByRole('heading', { name: /Agent Action Governance/i });
    await user.click(screen.getByRole('button', { name: /Evaluate tool authorization/ }));

    const alertBanner = await screen.findByRole('alert');
    expect(alertBanner).toHaveTextContent(/Could not reach the agent service/i);

    const matches = screen.getAllByText(/Could not reach the agent service/i);
    const toast = matches.find((el) => el.className.includes('cc-toast'));
    expect(toast).toBeTruthy();
    expect(toast).not.toHaveAttribute('role');
  });

  it('cancels a prior toast auto-dismiss timeout so an earlier timeout cannot clear a newer toast early', async () => {
    stubFetchRoutes({
      '/api/state': async () => {
        throw new TypeError('Failed to fetch');
      },
    });
    vi.useFakeTimers();
    try {
      render(<App />);
      const select = screen.getByLabelText(/Demo persona/i);

      act(() => {
        fireEvent.change(select, { target: { value: 'approver' } });
      });
      expect(screen.getByText(/Now viewing as Independent Approver/i)).toBeInTheDocument();

      // 2s later, a second toast replaces the first. With cancellation, this resets the
      // 4.5s window; without it, the first toast's own timeout is still scheduled to fire.
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      act(() => {
        fireEvent.change(select, { target: { value: 'owner' } });
      });
      expect(screen.getByText(/Now viewing as Business Owner/i)).toBeInTheDocument();

      // Total elapsed since the FIRST toast: 4500ms — its own (uncancelled) timeout would fire
      // here. The second toast was only shown 2500ms ago and must still be visible.
      act(() => {
        vi.advanceTimersByTime(2500);
      });
      expect(screen.getByText(/Now viewing as Business Owner/i)).toBeInTheDocument();

      // 4500ms after the SECOND toast was shown, it clears on schedule.
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(screen.queryByText(/Now viewing as Business Owner/i)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
