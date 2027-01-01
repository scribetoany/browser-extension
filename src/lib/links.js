/**
 * Which pages the extension can transcribe. Mirrors the server's link import
 * (scribetoany.com): X, Twitch, Loom, Google Drive and Dropbox share links and
 * direct media files work; TikTok and Instagram block downloads from servers,
 * so those videos have to be downloaded and uploaded instead.
 *
 * YouTube is handled apart: on a video page the extension saves the
 * transcript YouTube shows for it (its captions) instead of transcribing it
 * (see lib/youtube.js). Transcribing a YouTube video with AI happens on
 * scribetoany.com, whose dashboard imports YouTube links while the site's
 * YouTube import is on.
 */

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/**
 * The video id when `value` links to one YouTube video with a transcript
 * panel: a watch or live page, or a youtu.be link. Shorts have no transcript
 * panel, so they are not included.
 */
export function youTubeVideoId(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (host === 'youtu.be') {
    const id = url.pathname.split('/')[1];
    return VIDEO_ID.test(id ?? '') ? id : null;
  }
  if (host !== 'youtube.com' && !host.endsWith('.youtube.com')) return null;
  if (url.pathname === '/watch') {
    const id = url.searchParams.get('v');
    return VIDEO_ID.test(id ?? '') ? id : null;
  }
  const m = url.pathname.match(/^\/live\/([^/?#]+)/);
  return m && VIDEO_ID.test(m[1]) ? m[1] : null;
}

const MEDIA_EXTENSIONS =
  /\.(mp3|m4a|wav|aac|ogg|oga|opus|flac|wma|mp4|m4v|mov|webm|mkv|avi|mpeg|mpg|3gp)$/i;

const hostIs = (host, domains) =>
  domains.some((d) => host === d || host.endsWith(`.${d}`));

const SUPPORTED = [
  {
    name: 'X',
    domains: ['x.com', 'twitter.com'],
    path: /\/status\/\d+/,
  },
  {
    name: 'Twitch',
    domains: ['twitch.tv'],
    path: /^\/(videos\/\d+|[^/]+\/(clip|video)\/|[^/]+\/v\/)/,
    host: (h) => h === 'clips.twitch.tv',
  },
  { name: 'Loom', domains: ['loom.com'], path: /^\/(share|embed)\// },
  {
    name: 'Google Drive',
    domains: ['drive.google.com'],
    path: /^\/file\/d\/|^\/open/,
  },
  { name: 'Dropbox', domains: ['dropbox.com'], path: /^\/(s|scl\/fi)\// },
];

const BLOCKED = [
  { name: 'YouTube', domains: ['youtube.com', 'youtu.be'] },
  { name: 'TikTok', domains: ['tiktok.com'] },
  { name: 'Instagram', domains: ['instagram.com'] },
];

/**
 * { kind: 'supported', platform } | { kind: 'youtube', platform } |
 * { kind: 'blocked', platform } | { kind: 'media' } | { kind: 'none' }
 */
export function classifyLink(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return { kind: 'none' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { kind: 'none' };
  }
  if (youTubeVideoId(value)) return { kind: 'youtube', platform: 'YouTube' };
  const host = url.hostname.toLowerCase();
  for (const p of BLOCKED) {
    if (hostIs(host, p.domains)) return { kind: 'blocked', platform: p.name };
  }
  for (const p of SUPPORTED) {
    if (p.host?.(host) || (hostIs(host, p.domains) && p.path.test(url.pathname))) {
      return { kind: 'supported', platform: p.name };
    }
  }
  if (MEDIA_EXTENSIONS.test(url.pathname)) return { kind: 'media' };
  return { kind: 'none' };
}

export const canTranscribe = (value) => {
  const { kind } = classifyLink(value);
  return kind === 'supported' || kind === 'media';
};
