import { Component, ReactNode } from 'react';

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  declare props: { children: ReactNode };
  declare setState: (s: Partial<{ error: Error | null }>) => void;
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('Page error', error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center text-center p-6 gap-3">
        <div className="text-5xl">☁️</div>
        <h2 className="text-xl font-extrabold text-foreground">Something went wrong</h2>
        <p className="text-sm text-muted-foreground max-w-sm">This page could not load. Your files are safe — please try again.</p>
        <div className="flex gap-2 mt-2">
          <button onClick={() => this.setState({ error: null })}
            className="px-4 py-2 rounded-full bg-gradient-to-r from-blue-600 to-violet-600 text-white text-sm font-bold">Try again</button>
          <button onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-full border border-border text-sm font-bold text-foreground">Reload app</button>
        </div>
      </div>
    );
  }
}
