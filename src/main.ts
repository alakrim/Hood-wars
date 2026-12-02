import '@fontsource/barlow/400.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/800.css';
import './ui/style.css';
import { App } from './ui/app';

const app = new App(document.getElementById('stage')!, document.getElementById('ui')!);
// Handy for debugging in the browser console.
(window as unknown as { vulgo: App }).vulgo = app;

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* offline SW optional when served without scope permissions */
    });
  });
}
