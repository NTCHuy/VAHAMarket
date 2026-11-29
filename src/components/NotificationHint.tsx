import { useState } from 'react';
import { Bell, BellRing } from 'lucide-react';
import { useNotifications } from '@/context/NotificationContext';
import { isIosDevice, isStandalonePwa } from '@/lib/push';

interface NotificationHintProps {
  prominent?: boolean;
  className?: string;
}

export default function NotificationHint({ prominent = false, className = '' }: NotificationHintProps) {
  const { browserSupported, permission, pushBusy, requestBrowserPermission } = useNotifications();
  const [requesting, setRequesting] = useState(false);

  const canQuickEnable = browserSupported && permission === 'default';
  const showIosPwaTip = isIosDevice() && !isStandalonePwa();

  const onEnable = async () => {
    setRequesting(true);
    try {
      await requestBrowserPermission();
    } finally {
      setRequesting(false);
    }
  };

  return (
    <aside
      aria-label="Mẹo nhận thông báo nhanh"
      className={`rounded-2xl border px-4 py-3 text-xs leading-relaxed ${
        prominent
          ? 'border-[#0071E3]/20 bg-[#0071E3]/[0.05] text-[#1D1D1F] dark:border-[#2997FF]/25 dark:bg-[#2997FF]/10 dark:text-[#F5F5F7]'
          : 'border-black/[0.06] bg-[#F5F5F7] text-[#6E6E73] dark:border-white/[0.08] dark:bg-[#161617] dark:text-[#A1A1A6]'
      } ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <p className="flex min-w-0 flex-1 items-start gap-2">
          <Bell size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-[#0071E3] dark:text-[#2997FF]" />
          <span>
            <strong className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">Mẹo:</strong> Bật{' '}
            <strong>Thông báo đẩy nền</strong> (trong biểu tượng chuông) để nhận tin nhắn, trả giá và cập nhật đơn hàng ngay cả khi đã đóng trình duyệt
            {showIosPwaTip ? ' (trên iPhone/iPad: chọn Chia sẻ → Thêm vào Màn hình chính trước)' : ''}. Đồng thời kiểm tra email từ{' '}
            <code className="rounded-md border border-black/[0.08] bg-white px-1.5 py-0.5 font-mono text-[11px] text-[#1D1D1F] dark:border-white/[0.10] dark:bg-black/60 dark:text-[#F5F5F7]">
              vahamarket.vn@gmail.com
            </code>{' '}
            (kể cả mục <strong>Thư rác</strong>).
          </span>
        </p>

        {canQuickEnable && (
          <button
            type="button"
            disabled={requesting || pushBusy}
            onClick={() => void onEnable()}
            className="btn-primary shrink-0 py-1.5 text-xs"
          >
            <BellRing size={14} strokeWidth={1.75} />
            {requesting || pushBusy ? 'Đang bật...' : 'Bật thông báo nền'}
          </button>
        )}
      </div>
    </aside>
  );
}
