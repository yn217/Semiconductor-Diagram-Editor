import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';

const root = document.getElementById('root');
if (!root) throw new Error('CAD v2 bootstrap root is missing');
createRoot(root).render(<StrictMode><App /></StrictMode>);

