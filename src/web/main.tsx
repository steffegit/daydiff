import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import './styles.css';

const savedTheme = window.localStorage.getItem('daydiff.theme');
document.documentElement.dataset.theme = savedTheme === 'light' ? 'light' : 'dark';
// In the macOS desktop app the window has no title bar, so the header leaves room for the traffic lights.
if (/Electron/.test(navigator.userAgent) && /Mac/.test(navigator.platform)) document.documentElement.dataset.shell = 'mac-desktop';

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Root element is missing');
createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
