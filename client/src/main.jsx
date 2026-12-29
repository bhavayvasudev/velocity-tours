import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './main.css'
import App from './App.jsx'
import { ThemeProvider } from './context/ThemeContext.jsx'
import { applyTheme, readTheme } from './lib/theme.js'

applyTheme(readTheme());

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ThemeProvider><App /></ThemeProvider>
  </StrictMode>,
)
//fixing deploy
