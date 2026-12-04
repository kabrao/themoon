import { Component, type ReactNode } from 'react';

// If any part of the app throws while drawing, show a friendly message with a reload
// button instead of a blank window. Inline styles so it works even if the theme breaks.

type State = { error: Error | null };

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('TheMoon crashed:', error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div
        role="alert"
        style={{
          position: 'fixed',
          inset: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 12,
          padding: 24,
          background: '#0c0c0c',
          color: '#ececec',
          fontFamily: 'system-ui, sans-serif',
          textAlign: 'center',
        }}
      >
        <div style={{ fontSize: 40 }}>🌘</div>
        <h1 style={{ fontSize: 20, fontWeight: 600, margin: 0 }}>Something went wrong</h1>
        <p style={{ margin: 0, color: '#a3a3a3', maxWidth: 420 }}>
          TheMoon hit a snag while drawing this page. Reloading usually fixes it.
        </p>
        <button
          type="button"
          onClick={() => location.reload()}
          style={{
            marginTop: 8,
            padding: '10px 20px',
            border: 0,
            borderRadius: 999,
            background: '#f1dca7',
            color: '#141414',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Reload
        </button>
        <code style={{ marginTop: 16, fontSize: 12, color: '#757575', maxWidth: 560, wordBreak: 'break-word' }}>
          {String(this.state.error.message || this.state.error).slice(0, 300)}
        </code>
      </div>
    );
  }
}
