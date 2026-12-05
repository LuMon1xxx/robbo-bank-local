import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { appStore } from './store/appStore';
import { initThemeStore } from './store/themeStore';

initThemeStore();

await appStore.hydrate().catch(() => {
  // AppShell renders a retry UI if hydration fails
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
