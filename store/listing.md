# Store listing (Chrome Web Store, Edge Add-ons, Firefox Add-ons)

Packages: `npm run build` → `dist/scribetoany-chrome-<version>.zip` (Chrome and Edge) and `dist/scribetoany-firefox-<version>.zip` (Firefox).
Images: `store/screenshot-1.png`, `store/screenshot-2.png` (1280×800), `store/promo-tile-440x280.png`, icon `src/icons/icon-128.png`.

## Basics

- **Name:** ScribeToAny: Transcribe Video & Audio
- **Summary (≤132 chars, from the manifest):** Get YouTube transcripts and transcribe videos on X, Twitch, Loom, Google Drive and Dropbox into text and SRT/VTT subtitles.
- **Category:** Productivity (Chrome: "Productivity → Tools"; Edge: "Productivity"; Firefox: "Other" or "Productivity")
- **Language:** English
- **Website:** https://scribetoany.com/developers
- **Support:** https://scribetoany.com/contact (support@resend.scribetoany.com)
- **Privacy policy:** https://scribetoany.com/privacy
- **Source code:** https://github.com/scribetoany/browser-extension (MIT)
- **Price:** free (uses the user's ScribeToAny plan; the free plan has 100 minutes every month)

## Description

Transcribe the video you're watching into text and subtitles, without downloading anything.

ScribeToAny turns videos on X (Twitter), Twitch, Loom, Google Drive and Dropbox, and links to audio or video files, into accurate transcripts with timestamps. It detects about 98 languages automatically and can label speakers.

YouTube transcripts, free
• On a YouTube video, click the ScribeToAny icon and choose "Get transcript". The extension saves the transcript YouTube shows for the video (from its captions) to your ScribeToAny account, with timestamps.
• No minutes are used. Edit it, translate it into 134+ languages, or download SRT, VTT, TXT, DOCX and PDF.
• Videos without captions have no transcript to save: download those and upload the file on scribetoany.com.

Paste a YouTube link on scribetoany.com
• On scribetoany.com/tools/youtube-transcript-generator, paste any YouTube link and click "Get transcript". The extension reads that video's captions in your browser and shows the transcript on the page.
• No account needed to read, copy or download it (SRT, VTT, TXT, DOCX, PDF). Sign in to save it, summarize it with AI or translate it.
• The first time, the extension asks for access to youtube.com. It opens the video in a muted background tab for a few seconds, reads its captions and closes the tab.

How it works
• Open a video and click the ScribeToAny icon, or right-click a link and choose "Transcribe with ScribeToAny".
• Pick the language, or let ScribeToAny detect it.
• Get a notification when the transcript is ready. Copy the text, download SRT or TXT, or open it on scribetoany.com to edit it, translate it into 134+ languages with the timings kept, and export to VTT, DOCX, PDF and more.

What you need
• A ScribeToAny account. Sign up for free in the sign-in window: 100 minutes every month, no card.
• Transcriptions count toward your plan, the same as on the website. YouTube transcripts are free.

Good to know
• TikTok and Instagram block downloads from servers: download those videos and upload the file on scribetoany.com. On YouTube the extension saves the video's captions; to transcribe a YouTube video with AI, paste its link in your scribetoany.com dashboard (the free plan covers the first 5 minutes).
• Google Drive and Dropbox files need a link that anyone can open.

Privacy
• The extension sends only the link you choose to transcribe, and only to scribetoany.com.
• On a YouTube video, and only when you click "Get transcript", it reads that video's transcript from the page and sends it to scribetoany.com.
• When you paste a YouTube link on scribetoany.com and have allowed YouTube access, it opens that one video in a muted background tab, reads its captions and closes the tab. The captions go back to that scribetoany.com page only, and reach ScribeToAny's servers only if you choose to save the transcript.
• It doesn't read other pages or track your browsing.
• Uploaded media is deleted after transcription, and ScribeToAny never trains AI on your files.
• Open source: https://github.com/scribetoany/browser-extension

## Chrome Web Store: privacy practices tab

**Single purpose:** Get a text transcript of the video the user chooses (the current tab, a right-clicked link, or a YouTube link the user pastes on scribetoany.com): transcribed by ScribeToAny, or, for a YouTube video, read from the captions YouTube shows for it.

**Permission justifications:**
- `activeTab`: read the address and title of the current tab when the user opens the popup, to offer "Transcribe this video" for supported sites, and give `scripting` access to that one tab.
- `scripting`: on a YouTube video, and only after the user clicks "Get transcript" (or the right-click item), run a function in that tab that opens YouTube's own transcript panel and reads its lines. When the user pastes a YouTube link on scribetoany.com, run a function in the background tab the extension opened for that video, which turns on the player's captions and reads them. Nothing is injected into any other page or at any other time.
- `contextMenus`: add "Transcribe with ScribeToAny" to the right-click menu on supported links and media.
- `identity`: open the ScribeToAny sign-in window (OAuth 2.1 with PKCE) and receive the authorization code.
- `storage`: keep the sign-in tokens and the list of transcriptions the user started, on this device.
- `alarms`: check unfinished transcriptions every 30 seconds until they finish.
- `notifications`: tell the user when a transcription is done or failed.
- Host permission `https://scribetoany.com/*`: call the ScribeToAny API (sign-in, start a transcription, read its status and transcript), and run the content script (`bridge.js`) that lets scribetoany.com's YouTube tool ask the extension for a video's captions. The content script only relays those requests; it reads nothing else on the page.
- Optional host permission `https://www.youtube.com/*`: requested only when the user first pastes a YouTube link on scribetoany.com, in the extension's own window (`grant.html`). Used to open the pasted video in a muted background tab and read its captions there.

**Remote code:** No. All code is in the package; the extension only calls the ScribeToAny REST API.

**Data usage (suggested ticks, confirm when filling the form):**
- Authentication information: yes (OAuth tokens for the user's ScribeToAny account, stored locally and sent only to scribetoany.com).
- Website content: yes. The URL of the page or link the user chooses to transcribe is sent to scribetoany.com, and on a YouTube video the transcript text shown on that page, only when they click. Captions read for a link pasted on scribetoany.com go back to that page and are sent to ScribeToAny only if the user saves them. Nothing is collected in the background.
- Web history: no.
- Certify: not sold to third parties; not used for unrelated purposes; not used for creditworthiness or lending.

## Firefox (AMO)

- Add-on ID: `browser-extension@scribetoany.com`, minimum Firefox 140 (needed for `data_collection_permissions`).
- Data collection declared in the manifest: `authenticationInfo`, `browsingActivity` (the chosen link), `websiteContent` (a YouTube video's transcript, when the user asks for it).
- Source code: not minified or bundled, so no separate source upload should be needed.
- Firefox asks for access to scribetoany.com the first time you click "Sign in", and for access to youtube.com the first time a YouTube link is pasted on scribetoany.com (optional permission, asked in `grant.html`).

## Edge Add-ons

Upload the same Chrome zip. The extension registers whatever `identity.getRedirectURL()` returns in Edge, so no server change is needed; test sign-in once in Edge before submitting.

## After publishing

- Add the store links to https://scribetoany.com/developers.
- Check the listing page's link to scribetoany.com (rel) and record it in the backlink ledger.
