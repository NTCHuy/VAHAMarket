import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownLeft, ArrowUpRight, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatVND } from '@/lib/money';
import { getErrorMessage } from '@/lib/errors';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { Alert } from '@/components/ui';

type FilterMode = 'ALL' | 'IN' | 'OUT';

interface TransparencySummary {
  total_inflow_vnd: number;
  currently_held_vnd: number;
  total_paid_out_vnd: number;
  total_refunded_vnd: number;
  completed_orders_count: number;
  active_held_count: number;
  updated_at: string;
}

interface LedgerRow {
  event_id: string;
  direction: 'IN' | 'OUT_PAYOUT' | 'OUT_REFUND';
  event_at: string;
  amount: number;
  masked_code: string;
  item_title: string;
  order_status: string;
  reference_masked: string | null;
}

const PAGE_SIZE = 30;

const FILTERS: { id: FilterMode; label: string }[] = [
  { id: 'ALL', label: 'Tất cả' },
  { id: 'IN', label: 'Tiền vào' },
  { id: 'OUT', label: 'Tiền ra' },
];

const DIRECTION_META: Record<LedgerRow['direction'], { label: string; sign: '+' | '−'; cls: string }> = {
  IN: {
    label: 'Tiền vào',
    sign: '+',
    cls: 'border-transparent bg-emerald-500/10 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300',
  },
  OUT_PAYOUT: {
    label: 'Giải ngân',
    sign: '−',
    cls: 'border-transparent bg-[#0071E3]/10 text-[#0071E3] dark:bg-[#2997FF]/15 dark:text-[#2997FF]',
  },
  OUT_REFUND: {
    label: 'Hoàn tiền',
    sign: '−',
    cls: 'border-transparent bg-amber-500/10 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300',
  },
};

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function Transparency() {
  useDocumentTitle('Minh bạch dòng tiền', {
    description:
      'Sổ minh bạch dòng tiền trung gian 0% phí của VAHA Market — công khai trực tiếp tiền vào, giải ngân và hoàn tiền theo thời gian thực.',
    canonicalPath: '/transparency',
  });
  const [filter, setFilter] = useState<FilterMode>('ALL');
  const [summary, setSummary] = useState<TransparencySummary | null>(null);
  const [rows, setRows] = useState<LedgerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async (mode: FilterMode) => {
    setLoading(true);
    setError(null);
    try {
      const [sumRes, ledRes] = await Promise.all([
        supabase.rpc('get_escrow_transparency_summary'),
        supabase.rpc('get_escrow_transparency_ledger', {
          p_direction: mode,
          p_limit: PAGE_SIZE,
          p_offset: 0,
        }),
      ]);
      if (sumRes.error) throw sumRes.error;
      if (ledRes.error) throw ledRes.error;
      setSummary((sumRes.data ?? null) as TransparencySummary | null);
      const list = (ledRes.data ?? []) as LedgerRow[];
      setRows(list);
      setHasMore(list.length === PAGE_SIZE);
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData(filter);
  }, [filter, loadData]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const { data, error: err } = await supabase.rpc('get_escrow_transparency_ledger', {
        p_direction: filter,
        p_limit: PAGE_SIZE,
        p_offset: rows.length,
      });
      if (err) throw err;
      const more = (data ?? []) as LedgerRow[];
      setRows((prev) => [...prev, ...more]);
      setHasMore(more.length === PAGE_SIZE);
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="card flex flex-col gap-3 rounded-3xl p-6 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-2">
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0071E3] dark:text-[#2997FF]">
            <ShieldCheck size={14} strokeWidth={1.75} /> Dữ liệu trực tiếp từ hệ thống · 0% phí
          </p>
          <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7] sm:text-3xl">
            Minh bạch dòng tiền
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-[#6E6E73] dark:text-[#86868B]">
            Lịch sử tiền vào và tiền ra (giải ngân, hoàn tiền) được tổng hợp trực tiếp từ hệ thống đơn hàng. Thông tin cá nhân và số tài khoản được ẩn.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData(filter)}
          disabled={loading}
          className="btn-secondary shrink-0 self-start text-xs"
        >
          <RefreshCw size={14} strokeWidth={1.75} className={loading ? 'animate-spin' : ''} />
          Làm mới
        </button>
      </header>

      {error && <Alert kind="error">{error}</Alert>}

      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4" aria-label="Tổng hợp dòng tiền">
        <div className="card space-y-1 p-5">
          <p className="text-xs font-medium text-[#6E6E73] dark:text-[#86868B]">Đang giữ trung gian</p>
          <p className="text-lg font-semibold tracking-[-0.02em] tabular-nums text-[#0071E3] dark:text-[#2997FF] sm:text-xl">
            {summary ? formatVND(summary.currently_held_vnd) : '—'}
          </p>
          <p className="text-[11px] tabular-nums text-[#6E6E73] dark:text-[#86868B]">
            {summary ? `${summary.active_held_count} đơn đang xử lý` : 'Đang tải...'}
          </p>
        </div>

        <div className="card space-y-1 p-5">
          <p className="text-xs font-medium text-[#6E6E73] dark:text-[#86868B]">Tổng tiền đã vào</p>
          <p className="text-lg font-semibold tracking-[-0.02em] tabular-nums text-emerald-700 dark:text-emerald-400 sm:text-xl">
            {summary ? formatVND(summary.total_inflow_vnd) : '—'}
          </p>
          <p className="text-[11px] tabular-nums text-[#6E6E73] dark:text-[#86868B]">
            {summary ? `${summary.completed_orders_count} đơn hoàn tất` : 'Đang tải...'}
          </p>
        </div>

        <div className="card space-y-1 p-5">
          <p className="text-xs font-medium text-[#6E6E73] dark:text-[#86868B]">Đã giải ngân</p>
          <p className="text-lg font-semibold tracking-[-0.02em] tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7] sm:text-xl">
            {summary ? formatVND(summary.total_paid_out_vnd) : '—'}
          </p>
          <p className="text-[11px] text-[#6E6E73] dark:text-[#86868B]">Chuyển đủ 100% giá bán</p>
        </div>

        <div className="card space-y-1 p-5">
          <p className="text-xs font-medium text-[#6E6E73] dark:text-[#86868B]">Đã hoàn tiền</p>
          <p className="text-lg font-semibold tracking-[-0.02em] tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7] sm:text-xl">
            {summary ? formatVND(summary.total_refunded_vnd) : '—'}
          </p>
          <p className="text-[11px] text-[#6E6E73] dark:text-[#86868B]">Đơn hủy / khiếu nại</p>
        </div>
      </section>

      <section className="card overflow-hidden rounded-3xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] px-5 py-3.5 dark:border-white/[0.08]">
          <div className="flex flex-wrap items-center gap-1.5">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`rounded-full px-3.5 py-1 text-xs font-medium transition-colors ${
                  filter === f.id
                    ? 'bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#000000]'
                    : 'bg-white text-[#6E6E73] hover:text-[#1D1D1F] dark:bg-black/40 dark:text-[#A1A1A6] dark:hover:text-[#F5F5F7]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          {summary?.updated_at && (
            <p className="text-[11px] tabular-nums text-[#6E6E73] dark:text-[#86868B]">
              Cập nhật: {formatTime(summary.updated_at)}
            </p>
          )}
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-[#6E6E73] dark:text-[#86868B]">
            <Loader2 size={16} className="animate-spin" /> Đang tải...
          </div>
        ) : rows.length === 0 ? (
          <div className="px-4 py-12 text-center text-sm text-[#6E6E73] dark:text-[#86868B]">
            Chưa có giao dịch nào.
          </div>
        ) : (
          <div className="divide-y divide-black/[0.06] dark:divide-white/[0.08]">
            {rows.map((r) => {
              const meta = DIRECTION_META[r.direction];
              const isIn = r.direction === 'IN';
              return (
                <div
                  key={r.event_id}
                  className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${meta.cls}`}>
                        {isIn ? <ArrowDownLeft size={12} strokeWidth={2} /> : <ArrowUpRight size={12} strokeWidth={2} />}
                        {meta.label}
                      </span>
                      <span className="font-mono text-xs font-medium text-neutral-700 dark:text-neutral-300">
                        {r.masked_code}
                      </span>
                      {r.reference_masked && (
                        <span className="font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                          Mã GD {r.reference_masked}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">
                      {r.item_title}
                    </p>
                    <p className="text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
                      {formatTime(r.event_at)}
                    </p>
                  </div>

                  <div className="shrink-0 text-left tabular-nums sm:text-right">
                    <p
                      className={`text-sm font-semibold sm:text-base ${
                        isIn ? 'text-emerald-700 dark:text-emerald-400' : 'text-neutral-900 dark:text-neutral-100'
                      }`}
                    >
                      {meta.sign} {formatVND(r.amount)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {hasMore && (
          <div className="border-t border-neutral-200 px-4 py-3 text-center dark:border-neutral-800">
            <button type="button" onClick={() => void loadMore()} disabled={loadingMore} className="btn-secondary text-xs">
              {loadingMore && <Loader2 size={14} className="animate-spin" />}
              Tải thêm
            </button>
          </div>
        )}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-neutral-500 dark:text-neutral-400">
        <p>Mọi giao dịch trên VAHA Market đều miễn phí 0%.</p>
        <div className="flex items-center gap-3">
          <Link to="/support" className="font-medium text-blue-700 hover:underline dark:text-blue-400">
            Ủng hộ sàn
          </Link>
          <span>·</span>
          <Link to="/terms" className="hover:underline">
            Điều khoản
          </Link>
        </div>
      </div>
    </div>
  );
}
