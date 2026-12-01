/** Base URL of the Lumen API. Override at runtime with `window.__LUMEN_API__` (e.g. in index.html) for other environments. */
export const API_URL: string = (globalThis as { __LUMEN_API__?: string }).__LUMEN_API__ ?? 'http://localhost:5073';
