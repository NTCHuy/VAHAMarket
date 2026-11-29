import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { ANDROID_APK_URL, ANDROID_APP_VERSION } from '@/constants/appDownload';
import { detectMobilePlatform, isStandaloneApp } from '@/lib/pwa';

const DISMISS_STORAGE_KEY = 'vaha-app-banner-dismissed-at';
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 ngày

function isDismissedRecently(): boolean {
  try {
    const raw = localStorage.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

export default function AppDownloadBanner() {
  const [platform] = useState(() => detectMobilePlatform());
  const [standalone] = useState(() => isStandaloneApp());
  const [dismissed, setDismissed] = useState(() => isDismissedRecently());

  if (dismissed || standalone || platform === 'desktop') {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now()));
    } catch {
      // ignore storage errors
    }
  };

  const isIos = platform === 'ios';

  return (
    <aside
      aria-label={isIos ? 'Cài ứng dụng web trên iOS' : 'Tải ứng dụng VAHA Market cho Android'}
      className="border-b border-black/[0.06] bg-[#F5F5F7] dark:border-white/[0.08] dark:bg-[#161617]"
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2.5 px-3 py-2.5 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <img
            src="/logo.png"
            alt="VAHA Market"
            className="h-9 w-9 shrink-0 rounded-xl border border-black/[0.06] object-cover dark:border-white/[0.08]"
          />
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7]">
              {isIos ? 'VAHA Market trên iOS' : 'VAHA Market cho Android'}
            </p>
            <p className="line-clamp-1 text-[11px] text-[#6E6E73] dark:text-[#86868B]">
              {isIos ? (
                <span className="inline-flex items-center gap-1">
                  Bấm <Share size={11} strokeWidth={2} className="inline shrink-0" /> → Thêm vào Màn hình chính
                </span>
              ) : (
                `Bản ${ANDROID_APP_VERSION} · Tối ưu cho điện thoại`
              )}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!isIos && (
            <a
              href={ANDROID_APK_URL}
              download
              rel="noopener noreferrer"
              className="btn-primary h-8 whitespace-nowrap px-3.5 text-xs"
            >
              <Download size={13} strokeWidth={2} />
              Tải APK
            </a>
          )}
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Đóng thanh tải ứng dụng"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#86868B] transition-colors hover:bg-black/[0.06] hover:text-[#1D1D1F] dark:hover:bg-white/[0.10] dark:hover:text-[#F5F5F7]"
          >
            <X size={15} strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </aside>
  );
}
