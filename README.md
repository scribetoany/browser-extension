# ScribeToAny browser extension

Transcribe videos on X, Twitch, Loom, Google Drive and Dropbox into text and SRT/VTT subtitles with [ScribeToAny](https://scribetoany.com), without leaving the page, and save YouTube transcripts for free.

- **One click:** open a video, click the ScribeToAny icon, pick the language (or let it detect it) and transcribe.
- **Right-click:** "Transcribe with ScribeToAny" on a link to a supported video, or on an audio or video file.
- **YouTube transcripts:** on a YouTube video, "Get transcript" saves the transcript YouTube shows for it (from its captions) to your account, free, with no minutes used.
- **Paste a YouTube link on scribetoany.com:** the site's [YouTube transcript tool](https://scribetoany.com/tools/youtube-transcript-generator) asks the extension for the video's captions, which it reads in your browser and hands back to the page. No account needed to read or download them.
- **Get notified:** the extension tells you when the transcript is ready. Copy the text, download SRT or TXT, or open it on scribetoany.com to edit, translate and export to other formats.

Works in Chrome, Edge and Firefox. Uses your ScribeToAny account and its plan; the free plan includes 100 minutes every month.

TikTok and Instagram block downloads from servers, so videos from those sites have to be downloaded and uploaded on scribetoany.com instead. On YouTube the extension saves the video's own transcript instead of transcribing it; to transcribe a YouTube video with AI, for example one without captions, paste its link in your scribetoany.com dashboard (the free plan covers the first 5 minutes of a YouTube video).

## How it works

- **Sign-in:** OAuth 2.1 with PKCE through the browser's identity window. You approve "Browser extension" on scribetoany.com. Tokens are kept in the extension's local storage, and requests never send your website cookies.
- **API:** the same REST API as the [ScribeToAny CLI](https://github.com/scribetoany/cli) (`https://scribetoany.com/api/v1`).
- **YouTube:** when you click "Get transcript" (or the right-click item) on a video, the extension runs a function in that tab only (`scripting` + `activeTab`) that opens YouTube's transcript panel, reads its lines and posts them to `POST /api/v1/transcriptions/import`. Nothing is downloaded from YouTube, and nothing runs on other pages.
- **Links pasted on scribetoany.com:** a content script on scribetoany.com (`bridge.js`) relays the page's request to the background worker, which opens the video in a muted background tab, turns the player's captions on, reads the caption request the player makes, fetches the requested track with it, restores the captions setting and closes the tab (`lib/youtube-captions.js`). If the player makes no caption request, it reads the transcript panel instead. Needs the optional `https://www.youtube.com/*` permission, asked once in `grant.html`.
- **What is sent:** the link you choose to transcribe, on YouTube the transcript of the video you asked for, and your sign-in tokens, only to scribetoany.com. The extension does not track browsing. See the [privacy policy](https://scribetoany.com/privacy).

## Permissions

| Permission | Why |
| --- | --- |
| `activeTab` | Read the address of the current tab when you open the popup |
| `contextMenus` | The right-click "Transcribe with ScribeToAny" item |
| `scripting` | Read the transcript panel of the YouTube video you asked for (that tab only, after your click) |
| `identity` | The sign-in window |
| `storage` | Your sign-in tokens and the list of transcriptions you started |
| `alarms`, `notifications` | Check unfinished transcriptions and tell you when they are done |
| `https://scribetoany.com/*` | Call the ScribeToAny API, and the content script that lets the site's YouTube tool ask for captions |
| `https://www.youtube.com/*` (optional) | Open a video pasted on scribetoany.com in a background tab and read its captions; asked the first time you use it |

## Build

No dependencies and no bundler: the files in `src/` ship as written.

```bash
npm run build        # dist/chrome, dist/firefox and store zips
npm run build:local  # point at a dev server on http://localhost:3000
```

Load `dist/chrome` with "Load unpacked" on `chrome://extensions` (Developer mode), or `dist/firefox/manifest.json` from `about:debugging` in Firefox.

## License

MIT
