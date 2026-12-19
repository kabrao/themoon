import './styles.css';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { startFreshness } from './lib/freshness';
import { setMoonFavicon } from './lib/moon';
import { SkyRouter } from './lib/skyRouter';
import './lib/bossFx';
import { usePrefs } from './lib/prefs';
import { startTheme } from './lib/theme';
import { useVoice } from './voice/voice';

startTheme();
setMoonFavicon();
startFreshness(() => useVoice.getState().status !== 'idle');
setInterval(setMoonFavicon, 3_600_000);

const applyFontSize = (px: number) => document.documentElement.style.setProperty('--chat-font-size', `${px}px`);
applyFontSize(usePrefs.getState().chatFontSize);
usePrefs.subscribe((p, prev) => p.chatFontSize !== prev.chatFontSize && applyFontSize(p.chatFontSize));

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <SkyRouter>
      <App />
    </SkyRouter>
  </ErrorBoundary>,
);

// Desktop app 1.3.2 and older have no reload keys (no menu bar). Newer ones handle these in the app itself
// (Ctrl+F5 also clears the cache), so the page never sees them there.
if ((window as any).themoonDesktop) {
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'f5' || ((e.ctrlKey || e.metaKey) && k === 'r')) {
      e.preventDefault();
      location.reload();
    }
  });
}
