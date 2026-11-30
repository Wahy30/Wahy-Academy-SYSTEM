import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/cairo/400.css';
import '@fontsource/cairo/500.css';
import '@fontsource/cairo/600.css';
import '@fontsource/cairo/700.css';
import '@fontsource/cairo/800.css';
import { App } from './App';
import { Portal, Unsubscribe } from './PublicPages';
import './tokens.css';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {window.location.pathname === '/unsubscribe' ? <Unsubscribe /> : window.location.pathname === '/portal' ? <Portal /> : <App />}
  </StrictMode>,
);
