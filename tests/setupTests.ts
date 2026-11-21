import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

// jsdom does not implement layout/scrolling; App.tsx calls window.scrollTo(0, 0) on navigation.
window.scrollTo = () => {};

afterEach(() => {
  cleanup();
  // vi.stubGlobal('fetch', ...) is not reverted by the `restoreMocks` config option, so each
  // test's fetch stub must be explicitly torn down to prevent it leaking into the next test.
  vi.unstubAllGlobals();
});
