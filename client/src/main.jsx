import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MotionConfig } from 'framer-motion'
import './main.css'
import App from './App.jsx'
import { ThemeProvider } from './context/ThemeContext.jsx'
import { applyTheme, readTheme } from './lib/theme.js'

applyTheme(readTheme());

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {/* Respects the OS "reduce motion" setting for every framer-motion
        animation in the app from one place, instead of per component. */}
    <MotionConfig reducedMotion="user">
      <ThemeProvider><App /></ThemeProvider>
    </MotionConfig>
  </StrictMode>,
)
//fixing deploy
