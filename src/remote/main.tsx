// The phone page (remote.html): served by the PC's phone-access server, no desktop app around it
import React from 'react'
import ReactDOM from 'react-dom/client'
import { lang } from '../i18n'
import { App } from './App'
import './remote.css'

document.documentElement.lang = lang()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
