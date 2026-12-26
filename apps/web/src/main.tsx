import '@fontsource-variable/fredoka';
import '@fontsource-variable/nunito';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { applySavedLanguage } from './resume/resume.ts';
import { followDevice } from './ui/layout.ts';
import './styles/global.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');
applySavedLanguage();
followDevice();
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
