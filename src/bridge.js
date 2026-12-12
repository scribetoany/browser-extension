/**
 * Content script on scribetoany.com: lets the site's YouTube tools ask this
 * extension for a video's captions.
 *
 * A plain content script relaying window.postMessage, rather than
 * `externally_connectable`, because Firefox doesn't support web pages
 * messaging an extension directly. The page and this script agree on a small
 * protocol:
 *
 *   page -> extension  { source: 'scribetoany-page', type, id, payload }
 *   extension -> page  { source: 'scribetoany-extension', type: 'READY', version, capabilities }
 *                      { source: 'scribetoany-extension', type: 'RESPONSE', id, ok, result?, error? }
 *
 * Only messages from this same window and origin are relayed, and the
 * background worker checks again that they came from scribetoany.com. No
 * sign-in tokens or account data ever pass through here.
 *
 * Classic script (content scripts can't be modules), so it imports nothing.
 */
(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const PAGE = 'scribetoany-page';
  const EXTENSION = 'scribetoany-extension';
  const TYPES = new Set([
    'YOUTUBE_CAPTIONS',
    'YOUTUBE_PERMISSION',
    'YOUTUBE_PERMISSION_STATUS',
  ]);

  const post = (message) =>
    window.postMessage({ source: EXTENSION, ...message }, location.origin);

  const announce = () =>
    post({
      type: 'READY',
      version: api.runtime.getManifest().version,
      capabilities: ['youtube-captions'],
    });

  window.addEventListener('message', async (event) => {
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data;
    if (!data || data.source !== PAGE || typeof data.type !== 'string') return;
    if (data.type === 'PING') {
      announce();
      return;
    }
    if (!TYPES.has(data.type) || typeof data.id !== 'string') return;
    let response;
    try {
      response = await api.runtime.sendMessage({
        type: `page:${data.type}`,
        payload: data.payload ?? null,
      });
    } catch {
      response = { ok: false, error: 'EXTENSION_UNAVAILABLE' };
    }
    post({
      type: 'RESPONSE',
      id: data.id,
      ...(response ?? { ok: false, error: 'NO_RESPONSE' }),
    });
  });

  announce();
})();
