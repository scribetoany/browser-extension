import { ext } from './config.js';
import { readTranscriptInPage } from './youtube.js';

/**
 * A YouTube video's captions for scribetoany.com's YouTube tools: the visitor
 * pastes a link on the site, the page asks this extension (through the
 * content script, bridge.js), and the extension reads the captions in the
 * visitor's own browser.
 *
 * Our servers can't do this: YouTube blocks them, and even in a real browser
 * a caption file can only be fetched with the proof-of-origin token the
 * player itself attaches to its request. So the extension opens the video in
 * a muted background tab, turns the player's captions on, reads the caption
 * request the player makes, fetches the track the visitor wants with it, puts
 * the captions setting back and closes the tab. Nothing is forged: the only
 * request reused is the one the page made. When the player makes no caption
 * request, the transcript panel is read instead (lib/youtube.js).
 *
 * Needs the optional `https://www.youtube.com/*` host permission, which the
 * visitor grants once on grant.html.
 */

export const YOUTUBE_ORIGIN = 'https://www.youtube.com/*';

/**
 * Runs in the video's tab (page world), so it must not use anything from this
 * module's scope. Returns the video's metadata and caption tracks, plus the
 * segments of `wantLang` (or the default track), or `{ error }`. `wantKind`
 * ('manual' or 'asr') picks between tracks of the same language.
 */
export async function readCaptionsInPage(videoId, wantLang, wantKind) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Turning captions on and picking a track makes YouTube remember them (the
  // viewer's captions switch and preferred language) in localStorage, shared
  // with every YouTube tab. Note them now and put them back when done.
  const REMEMBERED = /^yt-player-(volume|.*caption.*)$/;
  const remembered = () =>
    Object.keys(localStorage).filter((k) => REMEMBERED.test(k));
  const saved = new Map(remembered().map((k) => [k, localStorage.getItem(k)]));
  const restore = () => {
    try {
      for (const k of remembered()) {
        if (!saved.has(k)) localStorage.removeItem(k);
      }
      for (const [k, v] of saved) {
        if (localStorage.getItem(k) !== v) localStorage.setItem(k, v);
      }
    } catch {}
  };

  // The player's caption request. The resource timing buffer fills up on a
  // busy page, so watch new entries as well as the ones already there.
  const captionUrls = [];
  const isCaptionUrl = (name) => {
    try {
      const u = new URL(name);
      return u.pathname === '/api/timedtext' && u.searchParams.get('v') === videoId;
    } catch {
      return false;
    }
  };
  try {
    performance.setResourceTimingBufferSize?.(2000);
  } catch {}
  const observer = new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      if (isCaptionUrl(e.name)) captionUrls.push(e.name);
    }
  });
  try {
    observer.observe({ type: 'resource', buffered: true });
  } catch {}
  const lastCaptionUrl = () =>
    captionUrls.at(-1) ??
    performance
      .getEntriesByType('resource')
      .map((e) => e.name)
      .filter(isCaptionUrl)
      .at(-1) ??
    null;

  try {
    let player = null;
    let response = null;
    for (let i = 0; i < 120; i++) {
      player = document.getElementById('movie_player');
      response = player?.getPlayerResponse?.() ?? null;
      if (response?.videoDetails?.videoId === videoId) break;
      await sleep(250);
    }
    if (response?.videoDetails?.videoId !== videoId) {
      return { error: 'NO_PLAYER' };
    }
    try {
      player.mute();
    } catch {}

    const details = response.videoDetails ?? {};
    const title = details.title || null;
    const durationSec = Number(details.lengthSeconds) || null;
    const status = response.playabilityStatus?.status;
    if (status && status !== 'OK') {
      return {
        error: 'UNPLAYABLE',
        title,
        reason: response.playabilityStatus?.reason ?? null,
      };
    }

    const list = response.captions?.playerCaptionsTracklistRenderer;
    const rawTracks = list?.captionTracks ?? [];
    const tracks = rawTracks.map((t) => ({
      languageCode: t.languageCode,
      name:
        t.name?.simpleText ??
        t.name?.runs?.map((r) => r.text).join('') ??
        t.languageCode,
      kind: t.kind === 'asr' ? 'asr' : 'manual',
    }));
    const meta = { videoId, title, durationSec, tracks };
    if (!rawTracks.length) return { ...meta, error: 'NO_CAPTIONS' };

    // The track to read: the one asked for (manual before auto), else the
    // video's default: on a dubbed video the auto-captions of the spoken
    // language, otherwise the default caption track, else the first manual.
    const audioTracks = list?.audioTracks ?? [];
    const audio = audioTracks[list?.defaultAudioTrackIndex ?? 0];
    const spoken = audio?.audioTrackId?.split(/[.-]/)[0];
    const kindOf = (t) => (t.kind === 'asr' ? 'asr' : 'manual');
    const pick =
      (wantLang &&
        ((wantKind &&
          rawTracks.find(
            (t) => t.languageCode === wantLang && kindOf(t) === wantKind
          )) ||
          rawTracks.find(
            (t) => t.languageCode === wantLang && t.kind !== 'asr'
          ) ||
          rawTracks.find((t) => t.languageCode === wantLang))) ||
      (audioTracks.length > 1 &&
        rawTracks.find(
          (t) => t.kind === 'asr' && t.languageCode.split('-')[0] === spoken
        )) ||
      rawTracks[audio?.defaultCaptionTrackIndex] ||
      rawTracks.find((t) => t.kind !== 'asr') ||
      rawTracks[0];

    // Ads play first and the player only fetches captions for the video.
    for (
      let i = 0;
      i < 360 && player.classList.contains('ad-showing');
      i++
    ) {
      await sleep(250);
    }

    const button = () => document.querySelector('.ytp-subtitles-button');
    const wasOn = button()?.getAttribute('aria-pressed') === 'true';
    let captionUrl = lastCaptionUrl();
    if (!captionUrl) {
      try {
        player.setOption('captions', 'track', {
          languageCode: pick.languageCode,
          ...(pick.kind ? { kind: pick.kind } : {}),
        });
      } catch {}
      if (button()?.getAttribute('aria-pressed') !== 'true') button()?.click();
      for (let i = 0; i < 60 && !captionUrl; i++) {
        await sleep(250);
        captionUrl = lastCaptionUrl();
      }
    }
    try {
      player.pauseVideo();
    } catch {}
    // Put the viewer's captions setting back: YouTube remembers it.
    if (!wasOn && button()?.getAttribute('aria-pressed') === 'true') {
      button().click();
    }
    if (!captionUrl) return { ...meta, error: 'NO_REQUEST' };

    // Each track's own address is signed for that track; the player's request
    // only lends the proof-of-origin token and the client it was minted for.
    const played = new URL(captionUrl);
    const url = new URL(pick.baseUrl, location.origin);
    for (const key of [
      'pot',
      'potc',
      'c',
      'cver',
      'cplayer',
      'cbrand',
      'cbr',
      'cbrver',
      'cos',
      'cosver',
      'cplatform',
    ]) {
      const value = played.searchParams.get(key);
      if (value != null) url.searchParams.set(key, value);
    }
    url.searchParams.set('fmt', 'json3');
    const body = await (
      await fetch(url.toString(), { credentials: 'include' })
    ).text();
    if (!body) return { ...meta, error: 'NO_REQUEST' };

    const lines = (JSON.parse(body).events ?? [])
      .filter((e) => Array.isArray(e.segs))
      .map((e) => ({
        startMs: Math.max(0, Math.round(e.tStartMs ?? 0)),
        endMs: Math.round((e.tStartMs ?? 0) + (e.dDurationMs ?? 0)),
        text: e.segs
          .map((s) => s.utf8 ?? '')
          .join('')
          .replace(/\s+/g, ' ')
          .trim(),
      }))
      .filter((s) => s.text)
      .sort((a, b) => a.startMs - b.startMs);
    // Auto-captions roll two lines at a time, so their events overlap: end
    // each line where the next starts.
    const segments = lines.map((s, i) => {
      const next = lines[i + 1]?.startMs;
      const endMs =
        next != null && s.endMs > next ? Math.max(next, s.startMs + 1) : s.endMs;
      return { ...s, endMs: endMs > s.startMs ? endMs : s.startMs + 1 };
    });
    if (!segments.length) return { ...meta, error: 'NO_REQUEST' };

    return {
      ...meta,
      language: pick.languageCode,
      kind: pick.kind === 'asr' ? 'asr' : 'manual',
      segments,
    };
  } finally {
    observer.disconnect();
    restore();
  }
}

/** Resolve once the tab has finished loading, or after `timeoutMs`. */
function tabLoaded(tabId, timeoutMs) {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      ext.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    };
    const onUpdated = (id, info) => {
      if (id === tabId && info.status === 'complete') done();
    };
    const timer = setTimeout(done, timeoutMs);
    ext.tabs.onUpdated.addListener(onUpdated);
    ext.tabs
      .get(tabId)
      .then((t) => {
        if (t.status === 'complete') done();
      })
      .catch(done);
  });
}

async function runInTab(tabId, func, args) {
  const results = await ext.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func,
    args,
  });
  return results?.[0]?.result ?? null;
}

/**
 * Open the video in a muted background tab, read its captions and close the
 * tab. Resolves to `{ videoId, title, durationSec, tracks, language, kind,
 * segments }` or `{ error }`; `segments` have `endMs` only when they came from
 * the caption file (the panel gives start times).
 */
export async function fetchYouTubeCaptions(videoId, wantLang, wantKind) {
  const tab = await ext.tabs.create({
    url: `https://www.youtube.com/watch?v=${videoId}`,
    active: false,
  });
  try {
    try {
      await ext.tabs.update(tab.id, { muted: true });
    } catch {}
    await tabLoaded(tab.id, 30_000);
    const read = await runInTab(tab.id, readCaptionsInPage, [
      videoId,
      wantLang ?? null,
      wantKind ?? null,
    ]);
    if (read?.error !== 'NO_REQUEST') return read ?? { error: 'NO_REQUEST' };

    // No caption request from the player: read the transcript panel instead.
    const panel = await runInTab(tab.id, readTranscriptInPage, []);
    if (!panel || panel.error) {
      return { ...read, error: panel?.error ?? 'NO_TRANSCRIPT' };
    }
    return {
      ...read,
      error: undefined,
      language: panel.language,
      kind: null,
      segments: panel.segments,
    };
  } finally {
    ext.tabs.remove(tab.id).catch(() => {});
  }
}
