import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'katex/dist/katex.min.css';
import './styles/tile-motion.css';
import './styles/dashboard.css';
import './styles/app.css';
import App from './App';
import { seedDevToken } from './core/session';

seedDevToken();

const container = document.getElementById('root');
if (!container) throw new Error('#root is missing from index.html');

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
