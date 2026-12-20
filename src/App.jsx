import { lazy, Suspense } from 'react'
import { useRoute } from './hooks.js'
import { StoreProvider, useStore } from './store.jsx'
import Home from './screens/Home.jsx'
import Theory from './screens/Theory.jsx'
import Exams from './screens/Exams.jsx'
import Session from './screens/Session.jsx'
import Result from './screens/Result.jsx'

const Labs = lazy(() => import('./screens/Labs.jsx'))
const Course = lazy(() => import('./screens/Course.jsx'))
const Trainer = lazy(() => import('./screens/Trainer.jsx'))
const Progress = lazy(() => import('./screens/Progress.jsx'))

const NAV = [['', 'Acasă'], ['teorie', 'Teorie'], ['simulari', 'Simulări'], ['practic', 'Practic'], ['antrenor', 'Antrenor'], ['curs', 'Curs'], ['progres', 'Progres']]

function Screen({ route }) {
  const { activity } = useStore()
  const [page = '', arg] = route
  switch (page) {
    case '': return <Home />
    case 'teorie': return <Theory preset={arg} key={arg} />
    case 'simulari': return <Exams />
    case 'sesiune': return <Session />
    case 'rezultat': return <Result id={arg} key={arg} />
    case 'practic': return <Labs id={arg} />
    case 'antrenor': return <Trainer onActivity={(a) => activity(a.total)} />
    case 'curs': return <Course topic={arg} />
    case 'progres': return <Progress />
    default: return <div className="card center"><h2>Pagina nu există</h2><a className="btn primary" href="#/">Acasă</a></div>
  }
}

export default function App() {
  const route = useRoute()
  const page = route[0] ?? ''
  return (
    <StoreProvider>
      <header className="topbar">
        <a className="logo" href="#/"><b>REȚELE</b> quiz</a>
        <nav aria-label="Navigare">
          {NAV.map(([path, label]) => (
            <a key={path} href={'#/' + path} className={page === path ? 'active' : ''} aria-current={page === path ? 'page' : undefined}>{label}</a>
          ))}
        </nav>
      </header>
      <main className={page === 'practic' && route[1] ? 'wide-main' : ''}>
        <Suspense fallback={<p className="center muted">Se încarcă…</p>}>
          <Screen route={route} />
        </Suspense>
      </main>
    </StoreProvider>
  )
}
