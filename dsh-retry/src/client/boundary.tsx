/**
 * Crash boundaries for the pill and the Settings page: a failing decorative or
 * settings component must not take down the composer or the settings shell.
 */
import * as React from "react";

import { STYLES } from "./styles.ts";

/** The composer pill's guard: logs and renders nothing, so the line disappears. */
export class PillCrashBoundary extends React.Component<
  { readonly children?: React.ReactNode },
  { readonly failed: boolean }
> {
  constructor(props: { readonly children?: React.ReactNode }) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    try {
      console.error("[dsh-retry] composer pill crashed:", error);
    } catch {
      // Logging must never become the crash.
    }
  }

  render(): React.ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

/** The Settings page's own crash face: keeps the message and stack on the page. */
export class PageCrashBoundary extends React.Component<
  { readonly title: string; readonly hint: string; readonly children?: React.ReactNode },
  { readonly error: unknown }
> {
  constructor(props: {
    readonly title: string;
    readonly hint: string;
    readonly children?: React.ReactNode;
  }) {
    super(props);
    this.state = { error: undefined };
  }

  static getDerivedStateFromError(error: unknown): { error: unknown } {
    return { error };
  }

  componentDidCatch(error: unknown): void {
    try {
      console.error("[dsh-retry] settings section crashed:", error);
    } catch {
      // Logging must never become the crash.
    }
  }

  render(): React.ReactNode {
    if (this.state.error === undefined) return this.props.children;
    const detail =
      this.state.error instanceof Error
        ? (this.state.error.stack ?? this.state.error.message)
        : String(this.state.error);
    return (
      <section className="retry-page">
        <style>{STYLES}</style>
        <h2 className="retry-title">{this.props.title}</h2>
        <p className="retry-notice retry-notice-error" role="alert">
          {this.props.hint}
        </p>
        <pre className="retry-crash">{detail}</pre>
      </section>
    );
  }
}
