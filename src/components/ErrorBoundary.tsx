import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'Nieznany błąd aplikacji.' };
  }

  componentDidCatch(error: Error) {
    console.error('Haraka Studio error:', error);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#09090b] p-6 text-[#f4f5f7]">
        <div className="max-w-md rounded-2xl border border-[#3d1e27] bg-[#16161b] p-6 text-center shadow-2xl">
          <AlertTriangle className="mx-auto mb-3 h-10 w-10 text-[#f4f4f5]" />
          <h1 className="font-display text-xl font-bold">Ups, coś się wysypało</h1>
          <p className="mt-2 text-sm text-[#a1a1aa]">{this.state.message}</p>
          <p className="mt-1 text-xs text-[#7a7a85]">Twoje projekty są bezpieczne w lokalnej pamięci przeglądarki (IndexedDB).</p>
          <button
            onClick={() => window.location.reload()}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#f4f4f5] px-4 py-2 text-sm font-bold text-[#09090b] hover:brightness-105"
          >
            <RotateCcw className="h-4 w-4" /> Odśwież studio
          </button>
        </div>
      </div>
    );
  }
}
