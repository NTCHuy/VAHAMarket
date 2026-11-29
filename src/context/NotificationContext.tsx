import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Bell, CheckCircle2, Package, ShieldAlert, Truck, Wallet, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatVND } from '@/lib/money';
import { listMyNotifications, markNotificationsRead } from '@/lib/notifications';
import {
  getCurrentPushSubscription,
  hasVapidPublicKey,
  isWebPushSupported,
  subscribeDevicePush,
  syncExistingPushSubscription,
  unsubscribeDevicePush,
} from '@/lib/push';
import { useAuth } from './AuthContext';
import type { Listing, Order, UserNotification } from '@/types';

type ToastKind = 'info' | 'success' | 'warning';

export interface AppToast {
  id: string;
  title: string;
  body: string;
  href?: string;
  actionLabel?: string;
  kind: ToastKind;
}

type BrowserPermission = NotificationPermission | 'unsupported';

interface NotificationContextValue {
  browserSupported: boolean;
  permission: BrowserPermission;
  browserEnabled: boolean;
  pushSupported: boolean;
  pushConfigured: boolean;
  pushSubscribed: boolean;
  pushBusy: boolean;
  requestBrowserPermission: () => Promise<BrowserPermission>;
  toggleBrowserNotifications: () => Promise<void>;
  pushToast: (toast: Omit<AppToast, 'id'>, browserTag?: string) => void;
  dismissToast: (id: string) => void;
  dbNotifications: UserNotification[];
  dbUnreadCount: number;
  dbLoading: boolean;
  refreshDbNotifications: () => Promise<void>;
  markRead: (notificationId?: string | null) => Promise<void>;
}

const STORAGE_KEY = 'vaha-browser-notifications';
const TOAST_DURATION_MS = 8000;

const NotificationContext = createContext<NotificationContextValue | undefined>(undefined);

function isBrowserNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

function getInitialPermission(): BrowserPermission {
  return isBrowserNotificationSupported() ? Notification.permission : 'unsupported';
}

function getSavedPreference(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'on';
  } catch {
    return false;
  }
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const navigate = useNavigate();

  const browserSupported = isBrowserNotificationSupported();
  const pushSupported = isWebPushSupported();
  const pushConfigured = hasVapidPublicKey();
  const [permission, setPermission] = useState<BrowserPermission>(getInitialPermission);
  const [prefEnabled, setPrefEnabled] = useState<boolean>(getSavedPreference);
  const [pushSubscribed, setPushSubscribed] = useState<boolean>(false);
  const [pushBusy, setPushBusy] = useState<boolean>(false);
  const [toasts, setToasts] = useState<AppToast[]>([]);
  const [dbNotifications, setDbNotifications] = useState<UserNotification[]>([]);
  const [dbUnreadCount, setDbUnreadCount] = useState(0);
  const [dbLoading, setDbLoading] = useState(false);

  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const dedupeRef = useRef<Map<string, number>>(new Map());
  const browserEnabled = browserSupported && permission === 'granted' && prefEnabled;
  const browserEnabledRef = useRef(browserEnabled);
  browserEnabledRef.current = browserEnabled;
  const pushSubscribedRef = useRef(pushSubscribed);
  pushSubscribedRef.current = pushSubscribed;
  const dbNotificationsRef = useRef<UserNotification[]>(dbNotifications);
  dbNotificationsRef.current = dbNotifications;

  // Đồng bộ trạng thái Web Push của thiết bị khi đăng nhập (và dọn subscription cũ nếu user đã tắt)
  useEffect(() => {
    if (!userId) {
      setPushSubscribed(false);
      return;
    }
    let alive = true;
    if (browserEnabled && pushSupported && pushConfigured) {
      syncExistingPushSubscription().then((ok) => {
        if (alive) setPushSubscribed(ok);
      });
    } else if (pushSupported) {
      getCurrentPushSubscription().then((sub) => {
        if (!alive) return;
        if (sub && !prefEnabled) {
          void unsubscribeDevicePush().finally(() => {
            if (alive) setPushSubscribed(false);
          });
        } else {
          setPushSubscribed(Boolean(sub && browserEnabled));
        }
      });
    }
    return () => {
      alive = false;
    };
  }, [userId, browserEnabled, prefEnabled, pushSupported, pushConfigured]);

  const dismissToast = useCallback((id: string) => {
    const t = timersRef.current.get(id);
    if (t) {
      clearTimeout(t);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<AppToast, 'id'>, browserTag?: string) => {
      const now = Date.now();
      if (dedupeRef.current.size > 100) {
        dedupeRef.current.forEach((ts, key) => {
          if (now - ts > 60_000) dedupeRef.current.delete(key);
        });
      }
      if (browserTag) {
        const last = dedupeRef.current.get(browserTag);
        if (last && now - last < 4000) return;
        dedupeRef.current.set(browserTag, now);
      }

      const id = `${now}-${Math.random().toString(36).slice(2, 8)}`;
      setToasts((prev) => [{ ...toast, id }, ...prev].slice(0, 4));

      const timer = setTimeout(() => {
        timersRef.current.delete(id);
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, TOAST_DURATION_MS);
      timersRef.current.set(id, timer);

      if (browserEnabledRef.current && !pushSubscribedRef.current) {
        try {
          const n = new Notification(toast.title, {
            body: toast.body,
            icon: '/logo.png',
            badge: '/logo.png',
            tag: browserTag ?? id,
          });
          n.onclick = () => {
            window.focus();
            if (toast.href) navigate(toast.href);
            n.close();
          };
        } catch {
          // Bỏ qua nếu trình duyệt chặn Notification trong ngữ cảnh hiện tại
        }
      }
    },
    [navigate],
  );

  const requestBrowserPermission = useCallback(async (): Promise<BrowserPermission> => {
    if (!browserSupported) {
      pushToast({
        title: 'Trình duyệt không hỗ trợ',
        body: 'Trình duyệt này không hỗ trợ thông báo đẩy.',
        kind: 'warning',
      });
      return 'unsupported';
    }

    setPushBusy(true);
    try {
      let nextPerm: NotificationPermission = Notification.permission;
      if (nextPerm === 'default') {
        try {
          nextPerm = await Notification.requestPermission();
        } catch {
          nextPerm = 'denied';
        }
      }
      setPermission(nextPerm);

      if (nextPerm === 'granted') {
        setPrefEnabled(true);
        try {
          localStorage.setItem(STORAGE_KEY, 'on');
        } catch {
          // ignore
        }

        let subscribed = false;
        if (userId && pushSupported && pushConfigured) {
          try {
            subscribed = await subscribeDevicePush();
          } catch {
            subscribed = false;
          }
        }
        setPushSubscribed(subscribed);

        pushToast({
          title: subscribed ? 'Đã bật thông báo nền' : 'Đã bật thông báo trình duyệt',
          body: subscribed
            ? 'Bạn vẫn nhận được thông báo ngay cả khi đã đóng trình duyệt.'
            : 'Bạn sẽ nhận thông báo khi đơn hàng, tin nhắn hoặc tin đăng có cập nhật.',
          kind: 'success',
        });
      } else {
        setPrefEnabled(false);
        setPushSubscribed(false);
        try {
          localStorage.setItem(STORAGE_KEY, 'off');
        } catch {
          // ignore
        }
        pushToast({
          title: 'Trình duyệt đang chặn thông báo',
          body: 'Bấm biểu tượng ổ khóa trên thanh địa chỉ và bật quyền Thông báo.',
          kind: 'warning',
        });
      }
      return nextPerm;
    } finally {
      setPushBusy(false);
    }
  }, [browserSupported, userId, pushSupported, pushConfigured, pushToast]);

  const toggleBrowserNotifications = useCallback(async () => {
    if (browserEnabled) {
      setPushBusy(true);
      try {
        await unsubscribeDevicePush();
        browserEnabledRef.current = false;
        pushSubscribedRef.current = false;
        setPushSubscribed(false);
        setPrefEnabled(false);
        try {
          localStorage.setItem(STORAGE_KEY, 'off');
        } catch {
          // ignore
        }
        pushToast({
          title: 'Đã tắt thông báo đẩy',
          body: 'Bạn vẫn xem được thông báo mới trong hộp chuông khi mở trang.',
          kind: 'info',
        });
      } finally {
        setPushBusy(false);
      }
      return;
    }
    await requestBrowserPermission();
  }, [browserEnabled, pushToast, requestBrowserPermission]);

  // Dọn timer khi unmount
  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, []);

  const refreshDbNotifications = useCallback(async () => {
    if (!userId) {
      setDbNotifications([]);
      setDbUnreadCount(0);
      return;
    }
    setDbLoading(true);
    try {
      const res = await listMyNotifications({ limit: 15, offset: 0 });
      setDbNotifications(res.items ?? []);
      setDbUnreadCount(res.unread_count ?? 0);
    } catch {
      // Giữ trạng thái an toàn nếu migration 019 chưa chạy
    } finally {
      setDbLoading(false);
    }
  }, [userId]);

  const markRead = useCallback(
    async (notificationId?: string | null) => {
      if (!userId) return;
      if (notificationId === undefined || notificationId === null) {
        setDbNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
        setDbUnreadCount(0);
      } else {
        const target = dbNotificationsRef.current.find((n) => n.id === notificationId);
        const shouldDecrement = target ? !target.is_read : true;
        setDbNotifications((prev) =>
          prev.map((n) => (n.id === notificationId ? { ...n, is_read: true } : n)),
        );
        if (shouldDecrement) {
          setDbUnreadCount((c) => Math.max(0, c - 1));
        }
      }
      try {
        const remaining = await markNotificationsRead(notificationId);
        setDbUnreadCount(remaining);
      } catch {
        void refreshDbNotifications();
      }
    },
    [userId, refreshDbNotifications],
  );

  // Tải hộp thông báo ban đầu khi đăng nhập
  useEffect(() => {
    void refreshDbNotifications();
  }, [refreshDbNotifications]);

  // Lắng nghe Realtime trên `orders`, `listings` và `user_notifications` (trên cùng 1 kênh)
  useEffect(() => {
    if (!userId) return;

    const handleSellerOrderUpdate = (payload: { new: Partial<Order>; old: Partial<Order> }) => {
      const next = payload.new;
      const prev = payload.old;
      if (!next.id || !next.status || next.status === prev.status) return;
      const itemTitle = next.listing_snapshot?.title ?? next.payment_code ?? 'Đơn hàng';
      const href = `/orders/${next.id}`;

      if (next.status === 'PAID_HELD') {
        pushToast(
          {
            title: 'Đơn hàng mới đã thanh toán',
            body: `Đơn "${itemTitle}" đã được sàn giữ tiền. Hãy quay video đóng gói 6 mặt và gửi hàng.`,
            href,
            actionLabel: 'Mở đơn',
            kind: 'success',
          },
          `order-paid-${next.id}`,
        );
      } else if (next.status === 'COMPLETED') {
        const payoutText = typeof next.seller_payout === 'number' ? ` (${formatVND(next.seller_payout)})` : '';
        pushToast(
          {
            title: 'Người mua đã nhận hàng',
            body: `Đơn "${itemTitle}" hoàn tất. Sàn đang chờ giải ngân${payoutText}.`,
            href,
            actionLabel: 'Xem đơn',
            kind: 'success',
          },
          `order-completed-${next.id}`,
        );
      } else if (next.status === 'PAID_OUT') {
        const payoutText = typeof next.seller_payout === 'number' ? ` ${formatVND(next.seller_payout)}` : '';
        pushToast(
          {
            title: 'Đã giải ngân thành công',
            body: `Đã chuyển${payoutText} cho đơn "${itemTitle}" về tài khoản của bạn.`,
            href,
            actionLabel: 'Xem chi tiết',
            kind: 'success',
          },
          `order-paidout-${next.id}`,
        );
      }
    };

    const handleBuyerOrderUpdate = (payload: { new: Partial<Order>; old: Partial<Order> }) => {
      const next = payload.new;
      const prev = payload.old;
      if (!next.id || !next.status || next.status === prev.status) return;
      const itemTitle = next.listing_snapshot?.title ?? next.payment_code ?? 'Đơn hàng';
      const href = `/orders/${next.id}`;

      if (next.status === 'SHIPPED') {
        const carrierInfo = next.carrier && next.tracking_code ? ` (${next.carrier}: ${next.tracking_code})` : '';
        pushToast(
          {
            title: 'Đơn hàng đang giao',
            body: `"${itemTitle}" đã được gửi đi${carrierInfo}. Nhớ quay video mở hộp đủ 6 mặt.`,
            href,
            actionLabel: 'Theo dõi đơn',
            kind: 'info',
          },
          `order-shipped-${next.id}`,
        );
      }
    };

    const handleListingUpdate = (payload: { new: Partial<Listing>; old: Partial<Listing> }) => {
      const next = payload.new;
      const prev = payload.old;
      if (!next.id || !next.status || next.status === prev.status) return;

      const title = next.title ?? 'Tin đăng';
      if (next.status === 'removed') {
        const reason = next.moderation_note ? ` Lý do: ${next.moderation_note}` : '';
        pushToast(
          {
            title: 'Tin đăng đã bị gỡ',
            body: `"${title}" đã bị gỡ khỏi sàn.${reason}`,
            href: '/my-listings',
            actionLabel: 'Xem tin của tôi',
            kind: 'warning',
          },
          `listing-removed-${next.id}`,
        );
        return;
      }

      if (prev.status && prev.status !== 'pending_review') return;

      if (next.status === 'active') {
        pushToast(
          {
            title: 'Tin đăng đã được duyệt',
            body: `"${title}" đã hiển thị trên sàn.`,
            href: `/listing/${next.id}`,
            actionLabel: 'Xem tin',
            kind: 'success',
          },
          `listing-approved-${next.id}`,
        );
      } else if (next.status === 'rejected') {
        const reason = next.rejection_reason ? ` Lý do: ${next.rejection_reason}` : '';
        pushToast(
          {
            title: 'Tin đăng cần chỉnh sửa',
            body: `"${title}" chưa được duyệt.${reason}`,
            href: '/my-listings',
            actionLabel: 'Sửa tin',
            kind: 'warning',
          },
          `listing-rejected-${next.id}`,
        );
      }
    };

    const channel = supabase
      .channel(`user-notifications:${userId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'orders', filter: `seller_id=eq.${userId}` },
        (p) => handleSellerOrderUpdate(p as unknown as { new: Partial<Order>; old: Partial<Order> }),
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'orders', filter: `buyer_id=eq.${userId}` },
        (p) => handleBuyerOrderUpdate(p as unknown as { new: Partial<Order>; old: Partial<Order> }),
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'listings', filter: `seller_id=eq.${userId}` },
        (p) => handleListingUpdate(p as unknown as { new: Partial<Listing>; old: Partial<Listing> }),
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'user_notifications', filter: `user_id=eq.${userId}` },
        (p) => {
          const item = (p as unknown as { new: UserNotification }).new;
          if (!item?.id) return;
          setDbNotifications((prev) => {
            if (prev.some((x) => x.id === item.id)) return prev;
            return [item, ...prev].slice(0, 15);
          });
          if (!item.is_read) setDbUnreadCount((c) => c + 1);

          const shouldToast =
            item.kind === 'REVIEW' ||
            item.kind === 'OFFER' ||
            item.kind === 'SAVED_SEARCH' ||
            item.kind === 'SYSTEM' ||
            (item.kind === 'LISTING' && item.title.includes('hết hạn'));

          if (shouldToast) {
            pushToast(
              {
                title: item.title,
                body: item.body,
                href: item.href ?? '/notifications',
                actionLabel: item.href ? 'Xem ngay' : 'Mở thông báo',
                kind: item.kind === 'SAVED_SEARCH' || item.kind === 'REVIEW' ? 'success' : 'info',
              },
              `db-notif-${item.id}`,
            );
          }
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId, pushToast]);

  const value = useMemo<NotificationContextValue>(
    () => ({
      browserSupported,
      permission,
      browserEnabled,
      pushSupported,
      pushConfigured,
      pushSubscribed,
      pushBusy,
      requestBrowserPermission,
      toggleBrowserNotifications,
      pushToast,
      dismissToast,
      dbNotifications,
      dbUnreadCount,
      dbLoading,
      refreshDbNotifications,
      markRead,
    }),
    [
      browserSupported,
      permission,
      browserEnabled,
      pushSupported,
      pushConfigured,
      pushSubscribed,
      pushBusy,
      requestBrowserPermission,
      toggleBrowserNotifications,
      pushToast,
      dismissToast,
      dbNotifications,
      dbUnreadCount,
      dbLoading,
      refreshDbNotifications,
      markRead,
    ],
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} onNavigate={(href) => navigate(href)} />
    </NotificationContext.Provider>
  );
}

function ToastIcon({ kind, title }: { kind: ToastKind; title: string }) {
  if (title.includes('giải ngân')) return <Wallet className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />;
  if (title.includes('đang giao')) return <Truck className="h-5 w-5 text-[#0071E3] dark:text-[#2997FF]" />;
  if (title.includes('thanh toán')) return <Package className="h-5 w-5 text-[#0071E3] dark:text-[#2997FF]" />;
  if (kind === 'success') return <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />;
  if (kind === 'warning') return <ShieldAlert className="h-5 w-5 text-amber-600 dark:text-amber-400" />;
  return <Bell className="h-5 w-5 text-[#0071E3] dark:text-[#2997FF]" />;
}

function ToastContainer({
  toasts,
  onDismiss,
  onNavigate,
}: {
  toasts: AppToast[];
  onDismiss: (id: string) => void;
  onNavigate: (href: string) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2.5"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className="pointer-events-auto overflow-hidden rounded-2xl border border-black/[0.08] bg-white/95 p-4 backdrop-blur-xl transition-all dark:border-white/[0.10] dark:bg-[#161617]/95"
        >
          <div className="flex items-start gap-3">
            <span className="mt-0.5 shrink-0">
              <ToastIcon kind={t.kind} title={t.title} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7]">{t.title}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-[#6E6E73] dark:text-[#A1A1A6]">{t.body}</p>
              {t.href && (
                <button
                  type="button"
                  onClick={() => {
                    onNavigate(t.href!);
                    onDismiss(t.id);
                  }}
                  className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#0071E3] hover:underline dark:text-[#2997FF]"
                >
                  {t.actionLabel ?? 'Xem chi tiết'} <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Đóng thông báo"
              className="rounded-full p-1 text-[#86868B] transition-colors hover:bg-black/[0.06] hover:text-[#1D1D1F] dark:hover:bg-white/[0.10] dark:hover:text-[#F5F5F7]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error('useNotifications phải được dùng bên trong <NotificationProvider>.');
  return ctx;
}
