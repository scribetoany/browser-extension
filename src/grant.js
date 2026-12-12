import { ext } from './lib/config.js';
import { YOUTUBE_ORIGIN } from './lib/youtube-captions.js';

/**
 * The window scribetoany.com opens (through the background worker) the first
 * time a visitor pastes a YouTube link: asks for the optional YouTube host
 * permission. permissions.request needs a click in an extension page, which
 * the website itself can't provide.
 */

const allow = document.getElementById('allow');
const status = document.getElementById('status');

async function showGranted() {
  if (!(await ext.permissions.contains({ origins: [YOUTUBE_ORIGIN] }))) {
    return false;
  }
  allow.hidden = true;
  status.textContent =
    "Done. Go back to scribetoany.com: your transcript is on its way.";
  setTimeout(() => window.close(), 1500);
  return true;
}

allow.addEventListener('click', async () => {
  status.textContent = '';
  try {
    // Must be the first await in the click handler: Firefox drops the user
    // gesture after any other await.
    const granted = await ext.permissions.request({ origins: [YOUTUBE_ORIGIN] });
    if (granted) {
      await showGranted();
    } else {
      status.textContent =
        "Not allowed. Without it ScribeToAny can't read YouTube captions; you can allow it any time from this window.";
    }
  } catch {
    status.textContent = 'Something went wrong. Please try again.';
  }
});

showGranted();
