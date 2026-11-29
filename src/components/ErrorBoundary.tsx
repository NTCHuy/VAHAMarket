import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Home, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
  variant?: 'fullscreen' | 'inline';
  resetKey?: string;
}

interface State {
  error: Error | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    const fullscreen = this.props.variant === 'fullscreen';
    return (
      <div className={fullscreen ? 'flex min-h-screen items-center justify-center bg-[#FBFBFD] p-4 dark:bg-[#000000]' : 'flex justify-center py-10'}>
        <div role="alert" className="card w-full max-w-md rounded-3xl p-7 text-center">
          <AlertTriangle size={24} strokeWidth={1.75} className="mx-auto text-amber-600 dark:text-amber-400" />
          <h1 className="mt-3 text-lg font-semibold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7]">Có lỗi hiển thị</h1>
          <p className="mt-1 text-sm text-[#6E6E73] dark:text-[#86868B]">
            Trang gặp sự cố tạm thời. Dữ liệu và tiền của bạn vẫn an toàn. Hãy tải lại trang.
          </p>
          <p className="mt-3 break-words rounded-2xl border border-black/[0.06] bg-white px-3.5 py-2.5 text-left font-mono text-xs text-[#6E6E73] dark:border-white/[0.08] dark:bg-black/40 dark:text-[#86868B]">{error.message}</p>
          <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <button type="button" onClick={() => window.location.reload()} className="btn-primary">
              <RefreshCw className="h-4 w-4" /> Tải lại trang
            </button>
            <a href="/" className="btn-secondary">
              <Home className="h-4 w-4" /> Quay về trang chủ
            </a>
          </div>
        </div>
      </div>
    );
  }
}
