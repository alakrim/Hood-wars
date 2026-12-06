import '@fontsource/barlow/400.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/800.css';
import './ui/style.css';
import { App } from './ui/app';

const app = new App(document.getElementById('stage')!, document.getElementById('ui')!);
// Handy for debugging in the browser console.
(window as unknown as { vulgo: App }).vulgo = app;

// The Android APK serves these same files from inside the app (android/): it is offline already, and a worker there
// would only keep an old build around after an update.
const inApk = location.hostname === 'appassets.androidplatform.net';
if ('serviceWorker' in navigator && import.meta.env.PROD && !inApk) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* offline SW optional when served without scope permissions */
    });
  });
}
