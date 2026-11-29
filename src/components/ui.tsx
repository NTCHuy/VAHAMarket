import type { ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info, Loader2 } from 'lucide-react';
import { safeHttpUrl } from '@/lib/url';

export function Spinner({ className = '' }: { className?: string }) {
  return <Loader2 className={`h-5 w-5 animate-spin text-neutral-400 ${className}`} aria-label="Đang tải" />;
}

export function PageLoader() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <Spinner className="h-7 w-7" />
    </div>
  );
}

type AlertKind = 'error' | 'success' | 'info';

const ALERT_STYLES: Record<AlertKind, { box: string; icon: string; Icon: typeof Info }> = {
  error: {
    box: 'border-red-600/20 bg-red-600/[0.06] text-red-900 dark:border-red-400/25 dark:bg-red-500/10 dark:text-red-200',
    icon: 'text-red-600 dark:text-red-400',
    Icon: AlertCircle,
  },
  success: {
    box: 'border-emerald-600/20 bg-emerald-600/[0.06] text-[#1D1D1F] dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-[#F5F5F7]',
    icon: 'text-emerald-600 dark:text-emerald-400',
    Icon: CheckCircle2,
  },
  info: {
    box: 'border-[#0071E3]/15 bg-[#0071E3]/[0.06] text-[#1D1D1F] dark:border-[#2997FF]/20 dark:bg-[#2997FF]/10 dark:text-[#F5F5F7]',
    icon: 'text-[#0071E3] dark:text-[#2997FF]',
    Icon: Info,
  },
};

export function Alert({ kind = 'info', children }: { kind?: AlertKind; children: ReactNode }) {
  const { box, icon, Icon } = ALERT_STYLES[kind];
  return (
    <div role={kind === 'error' ? 'alert' : 'status'} className={`flex gap-2.5 rounded-2xl border px-4 py-3 text-sm ${box}`}>
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${icon}`} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

interface FieldProps {
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
}

export function Field({ label, htmlFor, hint, error, required, children }: FieldProps) {
  return (
    <div>
      <label htmlFor={htmlFor} className="label">
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </label>
      {children}
      {error ? (
        <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>
      ) : hint ? (
        <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">{hint}</p>
      ) : null}
    </div>
  );
}

export function Avatar({ name, url, size = 32 }: { name: string; url: string | null; size?: number }) {
  const style = { width: size, height: size };
  const safeUrl = safeHttpUrl(url);
  if (safeUrl) {
    return <img src={safeUrl} alt="" referrerPolicy="no-referrer" style={style} className="shrink-0 rounded-full bg-neutral-100 object-cover dark:bg-neutral-800" />;
  }
  return (
    <span style={style} className="flex shrink-0 items-center justify-center rounded-full bg-[#0071E3]/10 text-xs font-semibold text-[#0071E3] dark:bg-[#2997FF]/15 dark:text-[#2997FF]">
      {name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}
