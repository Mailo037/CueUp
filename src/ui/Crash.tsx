import { Component, type ErrorInfo, type ReactNode } from 'react'
import { t } from '../copy'
import { IconReload } from './Icons'

/**
 * Catches a crash while drawing. Without it, one bad entry would leave everyone with a blank page.
 * `part`: only this part of the page is replaced, the rest keeps working.
 */
export class Guard extends Component<{ children: ReactNode; part?: boolean }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('CueUp:', error, info.componentStack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    if (this.props.part) {
      return (
        <div className="crash-part" role="alert">
          <p>{t.crashPart}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => this.setState({ failed: false })}>
            <IconReload size={16} />
            {t.retry}
          </button>
        </div>
      )
    }
    return (
      <div className="page gate">
        <main className="gate-main">
          <div className="gate-card card" role="alert">
            <h1 className="display gate-title">{t.crashTitle}</h1>
            <p>{t.crashBody}</p>
            <button type="button" className="btn btn-primary" onClick={() => location.reload()}>
              {t.reload}
            </button>
            <a className="btn btn-ghost" href="/">
              {t.toHome}
            </a>
          </div>
        </main>
      </div>
    )
  }
}
