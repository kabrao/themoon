import './styles.css';
// polish round 2 (Dec 2026): one file per area, loaded after the base so they win on ties
import './styles/polish-home.css';
import './styles/polish-chat.css';
import './styles/polish-settings.css';
import './styles/phone-head.css';
import './styles/feel-lamp.css';
import './styles/feel-fridge.css';
import './styles/feel-porch.css';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { startFreshness } from './lib/freshness';
import { setMoonFavicon } from './lib/moon';
import { SkyRouter } from './lib/skyRouter';
import './lib/bossFx';
import { usePrefs } from './lib/prefs';
import { startSalt } from './lib/salt';
import { startFeel } from './lib/feel';
import { placeSignatures } from './lib/signature';
import { useStore } from './lib/store';
import { startTheme } from './lib/theme';
import { useVoice } from './voice/voice';

startTheme();
startSalt();
startFeel();
// spread name colors over everyone this device knows, so no two friends share one
useStore.subscribe((st, prev) => {
  if (st.users !== prev.users) placeSignatures(Object.keys(st.users));
});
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
