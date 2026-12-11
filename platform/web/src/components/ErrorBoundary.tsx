import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="mx-auto max-w-2xl rounded-lg border border-danger-border bg-danger-soft p-6 space-y-3">
          <div className="flex items-center gap-2 text-danger font-semibold text-sm">
            <AlertTriangle className="h-5 w-5" />
            Page Render Error
          </div>
          <p className="text-xs font-mono text-ink break-words">
            {this.state.error.message}
          </p>
          <button
            type="button"
            onClick={() => {
              this.setState({ error: null });
              window.location.reload();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-moss hover:bg-moss-hover px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reload Page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
