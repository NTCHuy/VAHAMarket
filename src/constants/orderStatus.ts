import type { OrderStatus } from '@/types';

export const ORDER_STATUS_META: Record<OrderStatus, { label: string; cls: string }> = {
  PENDING_PAYMENT: { label: 'Chờ thanh toán', cls: 'border-transparent bg-amber-500/10 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300' },
  PAID_HELD: { label: 'Chờ gửi hàng', cls: 'border-transparent bg-[#0071E3]/10 text-[#0071E3] dark:bg-[#2997FF]/15 dark:text-[#2997FF]' },
  SHIPPED: { label: 'Đang giao', cls: 'border-transparent bg-sky-500/10 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300' },
  COMPLETED: { label: 'Đã nhận hàng', cls: 'border-transparent bg-emerald-500/10 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300' },
  PAID_OUT: { label: 'Hoàn tất', cls: 'border-transparent bg-emerald-500/10 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300' },
  CANCELLED: { label: 'Đã hủy', cls: 'border-transparent bg-black/[0.05] text-[#6E6E73] dark:bg-white/[0.08] dark:text-[#A1A1A6]' },
  EXPIRED: { label: 'Hết hạn', cls: 'border-transparent bg-black/[0.05] text-[#6E6E73] dark:bg-white/[0.08] dark:text-[#A1A1A6]' },
  DISPUTED: { label: 'Khiếu nại', cls: 'border-transparent bg-red-500/10 text-red-700 dark:bg-red-400/15 dark:text-red-300' },
  REFUNDED: { label: 'Hoàn tiền', cls: 'border-transparent bg-black/[0.05] text-[#6E6E73] dark:bg-white/[0.08] dark:text-[#A1A1A6]' },
};

export interface OrderFilter {
  id: string;
  label: string;
  statuses: OrderStatus[] | null;
}

export const ORDER_FILTERS: readonly OrderFilter[] = [
  { id: 'all', label: 'Tất cả', statuses: null },
  { id: 'pending', label: 'Chờ thanh toán', statuses: ['PENDING_PAYMENT'] },
  { id: 'paid', label: 'Chờ gửi hàng', statuses: ['PAID_HELD'] },
  { id: 'shipping', label: 'Đang giao', statuses: ['SHIPPED'] },
  { id: 'done', label: 'Hoàn tất', statuses: ['COMPLETED', 'PAID_OUT'] },
  { id: 'dispute', label: 'Khiếu nại', statuses: ['DISPUTED', 'REFUNDED'] },
  { id: 'closed', label: 'Đã hủy', statuses: ['CANCELLED', 'EXPIRED'] },
] as const;

export const CARRIERS: readonly string[] = ['GHTK', 'GHN', 'Viettel Post', 'J&T', 'SPX', 'Khác'] as const;
