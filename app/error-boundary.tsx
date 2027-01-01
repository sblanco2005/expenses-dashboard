"use client";

import { Component, type ReactNode } from "react";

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
