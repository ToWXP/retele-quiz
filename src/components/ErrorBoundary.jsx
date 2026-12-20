import { Component } from 'react'

// Also catches a lazy chunk that no longer exists after a new deploy: reloading fixes it.
export class ErrorBoundary extends Component {
  state = { error: null }
  static getDerivedStateFromError(error) {
    return { error }
  }
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="card center" role="alert" style={{ maxWidth: 520, margin: '80px auto' }}>
        <h2>Ceva nu a mers</h2>
        <p className="muted">{String(error.message || error)}</p>
        <p className="muted">Progresul tău este salvat.</p>
        <div className="row center">
          <button className="btn primary" onClick={() => location.reload()}>Reîncarcă</button>
          <button className="btn" onClick={() => { location.hash = '#/'; location.reload() }}>Pagina principală</button>
        </div>
      </div>
    )
  }
}
