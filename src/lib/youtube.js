import { ApiError, importCaptions } from './api.js';
import { ext } from './config.js';
import { addJob } from './jobs.js';

/**
 * YouTube transcripts from the video's own captions.
 *
 * The extension doesn't transcribe YouTube videos. What it does, in the
 * user's own browser and only when they click, is read the transcript YouTube
 * itself shows under the video ("Show transcript") and save it to their
 * account. Nothing is downloaded and no minutes are used. To transcribe a
 * video with AI (one without captions, say), the user pastes its link in the
 * scribetoany.com dashboard, which imports YouTube links while the site's
 * YouTube import is on, or uploads the file.
 */

/**
 * Runs inside the YouTube tab (page world), so it must not use anything from
 * this module's scope. Opens the transcript panel if needed, waits for its
 * lines and returns them with the video's metadata, or `{ error }`.
 */
export async function readTranscriptInPage() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const toMs = (stamp) => {
    const parts = stamp.trim().split(':').map(Number);
    if (!parts.length || parts.some((n) => !Number.isFinite(n))) return null;
    return parts.reduce((total, n) => total * 60 + n, 0) * 1000;
  };
  const isStamp = (text) => /^\d{1,2}(:\d{2}){1,2}$/.test(text.trim());

  // The video in the address bar; the player catches up a moment after a
  // move to another video, and until then describes the previous one.
  const url = new URL(location.href);
  const urlVideoId =
    url.searchParams.get('v') ??
    url.pathname.match(/^\/(?:shorts|live)\/([^/?#]+)/)?.[1] ??
    null;
  const player = document.getElementById('movie_player');
  let response = player?.getPlayerResponse?.() ?? null;
  for (
    let i = 0;
    i < 40 && urlVideoId && response?.videoDetails?.videoId !== urlVideoId;
    i++
  ) {
    await sleep(250);
    response = player?.getPlayerResponse?.() ?? null;
  }
  const details = response?.videoDetails ?? {};
  const tracks =
    response?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  const video = document.querySelector('video');
  const durationSec =
    Number(details.lengthSeconds) ||
    (video && Number.isFinite(video.duration) ? video.duration : null);
  const title =
    details.title || document.title.replace(/\s*-\s*YouTube\s*$/, '').trim();

  if (!tracks.length) return { error: 'NO_CAPTIONS', title };

  // New layout (transcript-segment-view-model) and the older one.
  const readLines = () => {
    const modern = [...document.querySelectorAll('transcript-segment-view-model')];
    if (modern.length) {
      return modern.map((seg) => {
        const leaves = [...seg.querySelectorAll('*')].filter(
          (e) => e.children.length === 0
        );
        const stamp =
          leaves.find(
            (e) => e.getAttribute('aria-hidden') === 'true' && isStamp(e.textContent)
          ) ?? leaves.find((e) => isStamp(e.textContent));
        const textNode = seg.querySelector('.ytAttributedStringHost');
        const text = textNode
          ? textNode.textContent
          : leaves
              .filter((e) => e !== stamp && !e.closest('[class*="Timestamp"]'))
              .map((e) => e.textContent)
              .join(' ');
        return { stamp: stamp?.textContent ?? '', text };
      });
    }
    return [...document.querySelectorAll('ytd-transcript-segment-renderer')].map(
      (seg) => ({
        stamp: seg.querySelector('.segment-timestamp')?.textContent ?? '',
        text: seg.querySelector('.segment-text')?.textContent ?? '',
      })
    );
  };

  const segmentNodes = () => [
    ...document.querySelectorAll(
      'transcript-segment-view-model, ytd-transcript-segment-renderer'
    ),
  ];

  // YouTube is a single-page app: right after moving to another video the
  // page data and then the transcript panel are swapped out a few seconds
  // late, and until then the panel still lists the previous video's lines.
  // Wait for the description to belong to this video, and if lines are
  // already showing early in playback, give the old ones time to be removed.
  const videoId = details.videoId;
  const descriptionIsCurrent = () => {
    const panel = document.querySelector(
      'ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-structured-description"]'
    );
    try {
      return JSON.stringify(panel?.data ?? panel?.__data?.data ?? '').includes(
        videoId
      );
    } catch {
      return true;
    }
  };
  if (videoId) {
    for (let i = 0; i < 40 && !descriptionIsCurrent(); i++) await sleep(250);
  }
  const shown = segmentNodes();
  const playedSec = Number(player?.getCurrentTime?.()) || 0;
  if (shown.length && playedSec < 10) {
    for (let i = 0; i < 10 && shown.every((n) => n.isConnected); i++) {
      await sleep(250);
    }
  }

  let lines = shown.length && shown.every((n) => n.isConnected) ? readLines() : [];
  if (!lines.length) {
    // "Show transcript" sits at the end of the (collapsed) description.
    document
      .querySelector('ytd-watch-metadata #description-inline-expander #expand')
      ?.click();
    // The description fills in after the page: wait for the button a while.
    const buttonSelector =
      'ytd-video-description-transcript-section-renderer button';
    for (let i = 0; i < 20 && !document.querySelector(buttonSelector); i++) {
      await sleep(250);
    }
    await sleep(300);
    // The page now carries two transcript sections and the first is hidden;
    // clicking it does nothing. Click the one on screen.
    const buttons = [...document.querySelectorAll(buttonSelector)];
    const button =
      buttons.find((b) => b.offsetParent !== null) ?? buttons.at(-1);
    if (button) {
      button.click();
    } else {
      // No button: open the panel directly, new layout first.
      for (const id of [
        'PAmodern_transcript_view',
        'engagement-panel-searchable-transcript',
      ]) {
        const panel = document.querySelector(
          `ytd-engagement-panel-section-list-renderer[target-id="${id}"]`
        );
        if (panel) {
          panel.setAttribute('visibility', 'ENGAGEMENT_PANEL_VISIBILITY_EXPANDED');
          break;
        }
      }
    }
    // Long videos can take well over 10 s to fill the panel.
    for (let i = 0; i < 80 && !lines.length; i++) {
      await sleep(250);
      lines = readLines();
    }
    // The panel can fill in batches: wait until the count stops growing.
    for (let i = 0, last = -1; i < 8 && lines.length !== last; i++) {
      last = lines.length;
      await sleep(250);
      lines = readLines();
    }
  }
  if (!lines.length) return { error: 'NO_TRANSCRIPT', title };

  const segments = lines
    .map((l) => ({
      startMs: toMs(l.stamp),
      text: l.text.replace(/\s+/g, ' ').trim(),
    }))
    .filter((s) => s.startMs != null && s.text);
  if (!segments.length) return { error: 'NO_TRANSCRIPT', title };

  // Which track the panel shows: the only one; on a dubbed video (several
  // audio tracks) the auto-captions of the spoken language; otherwise the
  // video's default caption track, or the first manual track. null when
  // unsure. The player's own caption setting is NOT a guide: the panel keeps
  // the default track whatever captions the viewer has switched on. And the
  // track list is sorted by language name, so "first manual track" alone
  // labelled an English TED talk as Arabic.
  let language = null;
  if (tracks.length === 1) {
    language = tracks[0].languageCode;
  } else {
    const list = response?.captions?.playerCaptionsTracklistRenderer;
    const audioTracks = list?.audioTracks ?? [];
    const audio = audioTracks[list?.defaultAudioTrackIndex ?? 0];
    if (audioTracks.length > 1) {
      // "ja.4" -> "ja"
      const spoken = audio?.audioTrackId?.split(/[.-]/)[0];
      language =
        tracks.find(
          (t) => t.kind === 'asr' && t.languageCode.split('-')[0] === spoken
        )?.languageCode ?? null;
    }
    if (!language) {
      language = tracks[audio?.defaultCaptionTrackIndex]?.languageCode ?? null;
    }
    if (!language) {
      language =
        (tracks.find((t) => t.kind !== 'asr') ?? tracks[0])?.languageCode ?? null;
    }
    // With several manual tracks the panel can follow the viewer's own
    // language instead (an English panel on a video whose default track is
    // Chinese). When the text is plainly in another script than the guess,
    // take the track written in that script.
    const scriptOfLanguage = (code) => {
      const base = String(code).split('-')[0];
      if (['zh', 'yue'].includes(base)) return 'han';
      if (base === 'ja') return 'kana';
      if (base === 'ko') return 'hangul';
      if (['ru', 'uk', 'bg', 'sr', 'be', 'mk', 'kk', 'mn'].includes(base)) {
        return 'cyrillic';
      }
      if (['ar', 'fa', 'ur', 'ps'].includes(base)) return 'arabic';
      if (['hi', 'mr', 'ne'].includes(base)) return 'devanagari';
      if (base === 'th') return 'thai';
      if (base === 'el') return 'greek';
      if (['he', 'iw', 'yi'].includes(base)) return 'hebrew';
      return 'latin';
    };
    const sample = segments
      .slice(0, 60)
      .map((s) => s.text)
      .join(' ');
    const count = (re) => (sample.match(re) || []).length;
    const scripts = {
      kana: count(/[\u3040-\u30ff]/g),
      han: count(/[\u4e00-\u9fff]/g),
      hangul: count(/[\uac00-\ud7af]/g),
      cyrillic: count(/[\u0400-\u04ff]/g),
      arabic: count(/[\u0600-\u06ff]/g),
      devanagari: count(/[\u0900-\u097f]/g),
      thai: count(/[\u0e00-\u0e7f]/g),
      greek: count(/[\u0370-\u03ff]/g),
      hebrew: count(/[\u0590-\u05ff]/g),
      latin: count(/[A-Za-z\u00c0-\u024f]/g),
    };
    // Japanese mixes kanji with kana: any real amount of kana means Japanese.
    if (scripts.kana > scripts.han * 0.1) scripts.kana += scripts.han;
    const textScript = Object.entries(scripts).sort((a, b) => b[1] - a[1])[0];
    if (
      textScript[1] > 20 &&
      language &&
      scriptOfLanguage(language) !== textScript[0]
    ) {
      const match = (t) => scriptOfLanguage(t.languageCode) === textScript[0];
      language =
        (tracks.find((t) => t.kind !== 'asr' && match(t)) ?? tracks.find(match))
          ?.languageCode ?? language;
    }
  }

  return {
    title,
    durationSec: durationSec && durationSec > 0 ? durationSec : null,
    language,
    segments,
  };
}

/** What to tell the user when a video's transcript can't be read. */
export const YOUTUBE_ERRORS = {
  NO_CAPTIONS:
    "This video has no captions, so there's no transcript to save. To transcribe it with AI, paste its link in your scribetoany.com dashboard or upload the file there.",
  NO_TRANSCRIPT:
    "Couldn't open YouTube's transcript for this video. Reload the page and try again, or paste its link in your scribetoany.com dashboard to transcribe it with AI.",
  NO_ACCESS:
    "Couldn't read this tab. Click the ScribeToAny icon on the YouTube video page and try again.",
};

/**
 * Read the transcript of the YouTube video open in `tabId`. Needs the
 * `scripting` permission and access to the tab, which clicking the toolbar
 * button or the right-click item grants (activeTab).
 */
async function readYouTubeTranscript(tabId) {
  let results;
  try {
    results = await ext.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: readTranscriptInPage,
    });
  } catch {
    return { error: 'NO_ACCESS' };
  }
  return results?.[0]?.result ?? { error: 'NO_TRANSCRIPT' };
}

/**
 * Read the open video's transcript and save it to the user's account. Returns
 * the saved job (already done) or throws an ApiError, with `code` set to one
 * of YOUTUBE_ERRORS' keys when the page had nothing to read.
 */
export async function importYouTubeTab(tab) {
  const read = await readYouTubeTranscript(tab.id);
  if (read.error) {
    throw new ApiError(
      422,
      read.error,
      YOUTUBE_ERRORS[read.error] ?? YOUTUBE_ERRORS.NO_TRANSCRIPT
    );
  }
  const { id, status, url } = await importCaptions({
    url: tab.url,
    title: read.title || tab.title || null,
    language: read.language,
    durationSec: read.durationSec,
    segments: read.segments,
  });
  const job = {
    id,
    status,
    name: read.title || tab.title || tab.url,
    sourceUrl: tab.url,
    url,
  };
  await addJob(job);
  return job;
}
