import './styles.css';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { startFreshness } from './lib/freshness';
import { setMoonFavicon } from './lib/moon';
import { usePrefs } from './lib/prefs';
import { useVoice } from './voice/voice';

setMoonFavicon();
startFreshness(() => useVoice.getState().status !== 'idle');
setInterval(setMoonFavicon, 3_600_000);

const applyFontSize = (px: number) => document.documentElement.style.setProperty('--chat-font-size', `${px}px`);
applyFontSize(usePrefs.getState().chatFontSize);
usePrefs.subscribe((p, prev) => p.chatFontSize !== prev.chatFontSize && applyFontSize(p.chatFontSize));

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </ErrorBoundary>,
);
