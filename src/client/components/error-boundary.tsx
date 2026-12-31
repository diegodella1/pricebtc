import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("UI boundary caught error:", error, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <main className="not-found" role="alert">
          <span>SIGNAL INTERRUPTED</span>
          <h1>{this.props.fallbackTitle ?? "SOMETHING WENT WRONG."}</h1>
          <p>A view failed to render or an update was deployed while this tab was open.</p>
          <button
            type="button"
            className="button button--light"
            onClick={() => window.location.reload()}
          >
            RELOAD PAGE ↻
          </button>
        </main>
      );
    }
    return this.props.children;
  }
}
