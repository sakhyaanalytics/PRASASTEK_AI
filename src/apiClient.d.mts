export interface ApiSuccessOutcome<T = unknown> {
  ok: true;
  kind: 'success';
  status: number;
  data: T;
}

export interface ApiNetworkFailure {
  ok: false;
  kind: 'network';
  error: string;
}

export interface ApiHttpFailure {
  ok: false;
  kind: 'http';
  status: number;
  data: unknown;
}

export interface ApiParseFailure {
  ok: false;
  kind: 'parse';
  status: number;
  error: string;
}

export type ApiOutcome<T = unknown> =
  | ApiSuccessOutcome<T>
  | ApiNetworkFailure
  | ApiHttpFailure
  | ApiParseFailure;

export interface ApiRequestDeps {
  fetch?: typeof fetch;
  apiBaseUrl?: string;
  /** QUICKWIN-13: send the JSON payload with PATCH instead of POST. */
  method?: 'PATCH';
}

export function apiRequest<T = unknown>(
  path: string,
  payload?: object,
  deps?: ApiRequestDeps,
): Promise<ApiOutcome<T>>;
