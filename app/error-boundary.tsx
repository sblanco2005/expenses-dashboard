"use client";

import { Component, type ReactNode } from "react";

export class RootBoundary extends Component<{ children: ReactNode; onReload: () => void }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <main className="shell">
          <section className="panel">
            <h1>Something went wrong — Reload data</h1>
            <p className="empty">{this.state.error.message}</p>
            <button className="primary" onClick={() => { this.setState({ error: null }); this.props.onReload(); }}>Reload data</button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}

export class PanelBoundary extends Component<{ title: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <section className="panel">
          <h2>{this.props.title}</h2>
          <p className="empty">This panel could not be shown. The rest of the board is still available.</p>
        </section>
      );
    }
    return this.props.children;
  }
}
