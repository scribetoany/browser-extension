import {
  ApiError,
  SIGNED_OUT,
  getTranscription,
  transcribeLink,
} from './lib/api.js';
import { AuthError, signIn, signOut } from './lib/auth.js';
import { BASE_URL, ext, siteUrl } from './lib/config.js';
import { addJob, isFinished, loadJobs, updateJob } from './lib/jobs.js';
import { canTranscribe, classifyLink } from './lib/links.js';
import { importYouTubeTab } from './lib/youtube.js';
import {
  YOUTUBE_ORIGIN,
  fetchYouTubeCaptions,
} from './lib/youtube-captions.js';

/**
 * Background worker: the right-click menu, sign-in (the popup closes when the
 * sign-in window opens, so the flow runs here) and checking unfinished
 * transcriptions so the user gets a notification when one is done.
 */

const MENU_ID = 'transcribe';
const POLL_ALARM = 'poll';
const POLL_MINUTES = 0.5;

// Link patterns the right-click menu appears on (see lib/links.js).
// YouTube video pages, where the page menu saves the video's transcript.
const YOUTUBE_PATTERNS = [
  '*://www.youtube.com/watch*',
  '*://m.youtube.com/watch*',
  '*://www.youtube.com/live/*',
];

const LINK_PATTERNS = [
  '*://*.x.com/*/status/*',
  '*://x.com/*/status/*',
  '*://*.twitter.com/*/status/*',
  '*://twitter.com/*/status/*',
  '*://*.twitch.tv/*',
  '*://twitch.tv/*',
  '*://*.loom.com/share/*',
  '*://loom.com/share/*',
  '*://drive.google.com/file/*',
  '*://*.dropbox.com/*',
  '*://dropbox.com/*',
];

ext.runtime.onInstalled.addListener(async () => {
  await ext.contextMenus.removeAll();
  ext.contextMenus.create({
    id: MENU_ID,
    title: 'Transcribe with ScribeToAny',
    contexts: ['link', 'video', 'audio'],
    targetUrlPatterns: LINK_PATTERNS,
  });
  ext.contextMenus.create({
    id: `${MENU_ID}-page`,
    title: 'Transcribe this video with ScribeToAny',
    contexts: ['page'],
    documentUrlPatterns: LINK_PATTERNS,
  });
  ext.contextMenus.create({
    id: `${MENU_ID}-youtube`,
    title: "Get this video's transcript with ScribeToAny",
    contexts: ['page', 'video'],
    documentUrlPatterns: YOUTUBE_PATTERNS,
  });
});

function notify(id, title, message) {
  ext.notifications.create(id, {
    type: 'basic',
    iconUrl: ext.runtime.getURL('icons/icon-128.png'),
    title,
    message,
  });
}

/** Start a transcription and remember it for polling. */
async function startTranscription(url, options = {}) {
  const job = await transcribeLink(url, options);
  await addJob({ id: job.id, status: job.status, sourceUrl: url });
  ext.alarms.create(POLL_ALARM, { periodInMinutes: POLL_MINUTES });
  return job;
}

/** Save the transcript of the YouTube video open in `tab`. */
async function saveYouTubeTranscript(tab) {
  try {
    const job = await importYouTubeTab(tab);
    notify(
      `job:${job.id}`,
      'Transcript saved',
      `${job.name} is in your ScribeToAny account. Click to open it.`
    );
  } catch (error) {
    notify(
      'failed-start',
      "Couldn't get the transcript",
      error instanceof ApiError && error.code === SIGNED_OUT
        ? 'Click the ScribeToAny icon in the toolbar to sign in first.'
        : error.message
    );
  }
}

ext.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === `${MENU_ID}-youtube`) {
    if (tab?.id != null) await saveYouTubeTranscript(tab);
    return;
  }
  const url =
    info.menuItemId === `${MENU_ID}-page`
      ? info.pageUrl
      : info.linkUrl || info.srcUrl;
  if (!url || !canTranscribe(url)) {
    const { kind, platform } = classifyLink(url ?? '');
    notify(
      'unsupported',
      "Can't transcribe this link",
      kind === 'youtube'
        ? 'Open the video, then click the ScribeToAny icon to save its transcript.'
        : kind === 'blocked' && platform === 'YouTube'
        ? 'The extension saves transcripts on a YouTube video page. To transcribe a video with AI, paste its link in your scribetoany.com dashboard.'
        : kind === 'blocked'
        ? `${platform} doesn't allow downloads from servers. Download the video and upload it on scribetoany.com.`
        : 'Works with X, Twitch, Loom, Google Drive and Dropbox links, or a direct link to an audio or video file.'
    );
    return;
  }
  try {
    await startTranscription(url);
    notify(
      'started',
      'Transcription started',
      "You'll get a notification when the transcript is ready."
    );
  } catch (error) {
    notify(
      'failed-start',
      "Couldn't start the transcription",
      error instanceof ApiError && error.code === SIGNED_OUT
        ? 'Click the ScribeToAny icon in the toolbar to sign in first.'
        : error.message
    );
  }
});

async function pollJobs() {
  const pending = (await loadJobs()).filter((j) => !isFinished(j.status));
  if (!pending.length) {
    ext.alarms.clear(POLL_ALARM);
    return;
  }
  for (const job of pending) {
    let current;
    try {
      current = await getTranscription(job.id);
    } catch (error) {
      if (error instanceof ApiError && error.code === SIGNED_OUT) return;
      if (error instanceof ApiError && error.status === 404) {
        await updateJob(job.id, { status: 'failed', error: 'Not found' });
      }
      continue;
    }
    if (!isFinished(current.status)) continue;
    await updateJob(job.id, {
      status: current.status,
      name: current.name,
      url: current.url,
      error: current.error,
    });
    notify(
      `job:${job.id}`,
      current.status === 'done' ? 'Transcript ready' : 'Transcription failed',
      current.status === 'done'
        ? `${current.name} is ready. Click to open it.`
        : current.error || 'Open ScribeToAny for details.'
    );
  }
}

ext.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === POLL_ALARM) pollJobs();
});

ext.notifications.onClicked.addListener(async (id) => {
  if (!id.startsWith('job:')) return;
  const job = (await loadJobs()).find((j) => j.id === id.slice(4));
  ext.tabs.create({ url: job?.url ?? siteUrl('/dashboard') });
  ext.notifications.clear(id);
});

/*
 * Requests from scribetoany.com's YouTube tools, relayed by bridge.js. No
 * sign-in needed: the captions go back to the page, and nothing reaches our
 * servers unless the visitor saves the transcript there.
 */

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const LANGUAGE = /^[A-Za-z0-9-]{1,20}$/;
const CAPTIONS_TIMEOUT_MS = 120_000;
const MAX_QUEUED = 3;

/** True when the message came from bridge.js on scribetoany.com. */
function fromSite(sender) {
  if (sender?.id !== ext.runtime.id || !sender.tab || !sender.url) return false;
  try {
    return new URL(sender.url).origin === new URL(BASE_URL).origin;
  } catch {
    return false;
  }
}

const hasYouTubeAccess = () =>
  ext.permissions.contains({ origins: [YOUTUBE_ORIGIN] });

/**
 * Open grant.html in a small window and resolve once the visitor has allowed
 * YouTube access (true) or closed the window (false).
 */
async function askForYouTubeAccess() {
  if (await hasYouTubeAccess()) return true;
  const win = await ext.windows.create({
    url: ext.runtime.getURL('grant.html'),
    type: 'popup',
    width: 460,
    height: 520,
  });
  return new Promise((resolve) => {
    const finish = (granted) => {
      ext.permissions.onAdded.removeListener(onAdded);
      ext.windows.onRemoved.removeListener(onRemoved);
      resolve(granted);
    };
    const onAdded = (added) => {
      if (added.origins?.includes(YOUTUBE_ORIGIN)) finish(true);
    };
    const onRemoved = async (id) => {
      if (id === win.id) finish(await hasYouTubeAccess());
    };
    ext.permissions.onAdded.addListener(onAdded);
    ext.windows.onRemoved.addListener(onRemoved);
  });
}

// One video at a time: each opens a tab, and a page firing off many requests
// shouldn't fill the visitor's tab strip.
let captionsQueue = Promise.resolve();
let queued = 0;

function queueCaptions(task) {
  if (queued >= MAX_QUEUED) return Promise.resolve({ ok: false, error: 'BUSY' });
  queued++;
  const run = captionsQueue.then(task, task);
  captionsQueue = run.catch(() => {});
  return run.finally(() => {
    queued--;
  });
}

async function readCaptions(videoId, lang, kind) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(
      () => resolve({ error: 'TIMEOUT' }),
      CAPTIONS_TIMEOUT_MS
    );
  });
  try {
    const read = await Promise.race([
      fetchYouTubeCaptions(videoId, lang, kind),
      timeout,
    ]);
    return read?.error
      ? { ok: false, error: read.error, result: read }
      : { ok: true, result: read };
  } catch {
    return { ok: false, error: 'NO_TRANSCRIPT' };
  } finally {
    clearTimeout(timer);
  }
}

async function handleSiteMessage(type, payload) {
  switch (type) {
    case 'page:YOUTUBE_PERMISSION_STATUS':
      return { ok: true, result: { granted: await hasYouTubeAccess() } };
    case 'page:YOUTUBE_PERMISSION':
      return { ok: true, result: { granted: await askForYouTubeAccess() } };
    case 'page:YOUTUBE_CAPTIONS': {
      const videoId = payload?.videoId;
      const lang = payload?.lang ?? null;
      const kind = payload?.kind ?? null;
      if (!VIDEO_ID.test(String(videoId))) {
        return { ok: false, error: 'BAD_REQUEST' };
      }
      if (lang != null && !LANGUAGE.test(String(lang))) {
        return { ok: false, error: 'BAD_REQUEST' };
      }
      if (kind != null && kind !== 'manual' && kind !== 'asr') {
        return { ok: false, error: 'BAD_REQUEST' };
      }
      if (!(await hasYouTubeAccess())) {
        return { ok: false, error: 'NEEDS_PERMISSION' };
      }
      return queueCaptions(() => readCaptions(videoId, lang, kind));
    }
    default:
      return { ok: false, error: 'BAD_REQUEST' };
  }
}

// Messages from the popup, and from the site through bridge.js.
ext.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (typeof message?.type === 'string' && message.type.startsWith('page:')) {
    if (!fromSite(sender)) return false;
    handleSiteMessage(message.type, message.payload)
      .then(sendResponse)
      .catch(() => sendResponse({ ok: false, error: 'NO_TRANSCRIPT' }));
    return true;
  }
  const run = async () => {
    switch (message?.type) {
      case 'signIn':
        await signIn();
        // The popup closed when the sign-in window opened: bring it back.
        // openPopup needs Chrome 127+ and a focused window; ignore failures.
        try {
          await ext.action.openPopup?.();
        } catch {
          // no focused window, or not supported
        }
        return { ok: true };
      case 'signOut':
        await signOut();
        return { ok: true };
      case 'transcribe':
        return {
          ok: true,
          job: await startTranscription(message.url, message.options),
        };
      default:
        return { ok: false, error: 'Unknown message' };
    }
  };
  run()
    .then(sendResponse)
    .catch((error) =>
      sendResponse({
        ok: false,
        error:
          error instanceof AuthError || error instanceof ApiError
            ? error.message
            : 'Something went wrong. Please try again.',
        code: error instanceof ApiError ? error.code : null,
      })
    );
  return true;
});
