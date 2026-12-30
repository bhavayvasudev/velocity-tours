import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './main.css'
import App from './App.jsx'
import { ThemeProvider } from './context/ThemeContext.jsx'
import { applyTheme, readTheme } from './lib/theme.js'
import { loadPrimaryRoute } from './lib/routeModules'
import { prepareDashboardStartup } from './lib/dashboardData'

applyTheme(readTheme());
prepareDashboardStartup(window.__velocityStartup);

const render = () => createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ThemeProvider><App /></ThemeProvider>
  </StrictMode>,
)

if (/^\/app(?:\/|$)/.test(window.location.pathname)) {
  const routes = [loadPrimaryRoute('layout')];
  if (/^\/app\/?$/.test(window.location.pathname)) routes.push(loadPrimaryRoute('overview'));
  // HTML already fetched these public modules. Resolve them together before
  // mounting to avoid nested React.lazy fallback/commit delays on a cold load.
  void Promise.allSettled(routes).then(render);
} else render();
//fixing deploy
