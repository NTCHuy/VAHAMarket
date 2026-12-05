import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Heart, QrCode, Server, ShieldCheck, Sparkles, Users } from 'lucide-react';
import { SUPPORT_ACCOUNT, SUPPORT_PRESET_AMOUNTS } from '@/constants/support';
import { ESCROW_ACCOUNT } from '@/constants/payment';
import { BRAND_NAME, DISCORD_SERVER_URL, GROUP_URL } from '@/constants/links';
import { buildVietQrUrl, isValidAccountNo, normalizeAccountName, sanitizeTransferContent } from '@/lib/vietqr';
import { formatVND } from '@/lib/money';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import CopyButton from '@/components/CopyButton';
import { Alert, Field } from '@/components/ui';

const OPERATING_COSTS = [
  {
    icon: Server,
    title: 'Máy chủ & Lưu trữ',
    desc: 'Duy trì cơ sở dữ liệu, ảnh sản phẩm và đối soát tự động 24/7.',
  },
  {
    icon: ShieldCheck,
    title: 'Thanh toán & Thông báo',
    desc: 'Nhận diện chuyển khoản tự động và gửi email đơn hàng tức thì.',
  },
  {
    icon: Users,
    title: 'Vận hành 0% phí',
    desc: 'Miễn phí 100% giao dịch trung gian cho cộng đồng chơi âm thanh.',
  },
] as const;

export default function Support() {
  useDocumentTitle('Ủng hộ sàn', {
    description:
      'Ủng hộ tự nguyện giúp duy trì máy chủ và hạ tầng cho VAHA Market — sàn trung gian đồ âm thanh 0% phí, phi lợi nhuận của cộng đồng.',
    canonicalPath: '/support',
  });
  const [selectedPreset, setSelectedPreset] = useState<number | null>(50_000);
  const [customAmount, setCustomAmount] = useState('');
  const [senderNote, setSenderNote] = useState('');

  const amount = useMemo(() => {
    if (selectedPreset !== null) return selectedPreset;
    const digits = customAmount.replace(/\D/g, '');
    if (!digits) return undefined;
    const parsed = parseInt(digits, 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
  }, [selectedPreset, customAmount]);

  const transferContent = useMemo(() => {
    const extra = senderNote.trim();
    const raw = extra ? `${SUPPORT_ACCOUNT.defaultMessage} ${extra}` : SUPPORT_ACCOUNT.defaultMessage;
    return sanitizeTransferContent(raw) || SUPPORT_ACCOUNT.defaultMessage;
  }, [senderNote]);

  const conflictsWithEscrow =
    SUPPORT_ACCOUNT.accountNo.trim().toUpperCase() === ESCROW_ACCOUNT.accountNo.trim().toUpperCase();

  const isConfigured =
    /^\d{6}$/.test(SUPPORT_ACCOUNT.bin) &&
    isValidAccountNo(SUPPORT_ACCOUNT.accountNo) &&
    SUPPORT_ACCOUNT.accountName.trim().length > 0;

  const qrUrl = useMemo(() => {
    if (!isConfigured) return null;
    try {
      return buildVietQrUrl({
        bin: SUPPORT_ACCOUNT.bin,
        accountNo: SUPPORT_ACCOUNT.accountNo,
        accountName: SUPPORT_ACCOUNT.accountName,
        amount,
        addInfo: transferContent,
        template: 'compact2',
      });
    } catch {
      return null;
    }
  }, [isConfigured, amount, transferContent]);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="card space-y-2.5 rounded-3xl p-6 sm:p-7">
        <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0071E3] dark:text-[#2997FF]">
          <Heart size={13} strokeWidth={1.75} /> 0% Phí · Của Cộng Đồng, Vì Cộng Đồng
        </p>
        <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7] sm:text-3xl">
          Ủng hộ duy trì {BRAND_NAME}
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-[#6E6E73] dark:text-[#86868B]">
          {BRAND_NAME} hoạt động phi lợi nhuận với <strong className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">0% phí giao dịch</strong>. Mọi đóng góp tự nguyện giúp duy trì máy chủ để sàn luôn ổn định và miễn phí.
        </p>
      </header>

      <div className="grid min-w-0 gap-6 lg:grid-cols-[1.15fr_1fr]">
        <section className="card min-w-0 space-y-5 rounded-3xl p-6">
          <div className="space-y-1">
            <h2 className="flex items-center gap-2 text-base font-semibold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7]">
              <Sparkles size={17} strokeWidth={1.75} className="text-[#0071E3] dark:text-[#2997FF]" />
              Chọn mức ủng hộ
            </h2>
            <p className="text-xs text-[#6E6E73] dark:text-[#86868B]">
              Chọn mức gợi ý, nhập số tiền khác hoặc tự nhập trên ứng dụng ngân hàng.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {SUPPORT_PRESET_AMOUNTS.map((val) => {
              const active = selectedPreset === val;
              return (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    setSelectedPreset(val);
                    setCustomAmount('');
                  }}
                  className={`rounded-full border px-3 py-2 text-xs sm:text-sm font-medium tabular-nums transition-colors ${
                    active
                      ? 'border-[#0071E3] bg-[#0071E3] text-white'
                      : 'border-black/[0.08] bg-white text-[#1D1D1F] hover:border-black/[0.16] dark:border-white/[0.10] dark:bg-black/40 dark:text-[#F5F5F7] dark:hover:bg-white/[0.06]'
                  }`}
                >
                  {formatVND(val)}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setSelectedPreset(null)}
              className={`rounded-full border px-3 py-2 text-xs sm:text-sm font-medium transition-colors ${
                selectedPreset === null
                  ? 'border-[#0071E3] bg-[#0071E3] text-white'
                  : 'border-black/[0.08] bg-white text-[#6E6E73] hover:text-[#1D1D1F] dark:border-white/[0.10] dark:bg-black/40 dark:text-[#A1A1A6] dark:hover:text-[#F5F5F7]'
              }`}
            >
              Tùy chọn
            </button>
          </div>

          {selectedPreset === null && (
            <Field label="Số tiền ủng hộ (VNĐ)" htmlFor="support-amount" hint="Bỏ trống nếu muốn tự nhập khi quét QR.">
              <div className="relative">
                <input
                  id="support-amount"
                  className="input pr-10 text-right font-mono tabular-nums"
                  inputMode="numeric"
                  placeholder="Ví dụ: 150.000"
                  value={customAmount ? new Intl.NumberFormat('vi-VN').format(parseInt(customAmount, 10)) : ''}
                  onChange={(e) => setCustomAmount(e.target.value.replace(/\D/g, '').slice(0, 9))}
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-neutral-400">₫</span>
              </div>
            </Field>
          )}

          <Field
            label="Lời nhắn (không bắt buộc)"
            htmlFor="support-note"
            hint={`Nội dung chuyển khoản: ${transferContent}`}
          >
            <input
              id="support-note"
              className="input"
              maxLength={30}
              placeholder="Ví dụ: Tên của bạn"
              value={senderNote}
              onChange={(e) => setSenderNote(e.target.value)}
            />
          </Field>

          <div className="space-y-3 border-t border-neutral-200 pt-4 dark:border-neutral-800">
            {OPERATING_COSTS.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="flex items-start gap-2.5">
                  <Icon size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-blue-700 dark:text-blue-400" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">{item.title}</p>
                    <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">{item.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="card flex min-w-0 flex-col items-center justify-between space-y-4 rounded-3xl p-6">
          <div className="w-full space-y-1 text-center">
            <h2 className="flex items-center justify-center gap-2 text-base font-semibold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7]">
              <QrCode size={17} strokeWidth={1.75} className="text-[#0071E3] dark:text-[#2997FF]" />
              Mã VietQR ủng hộ
            </h2>
            <p className="text-xs text-[#6E6E73] dark:text-[#86868B]">
              Quét bằng ứng dụng ngân hàng hoặc ví điện tử.
            </p>
          </div>

          {conflictsWithEscrow ? (
            <div className="w-full space-y-3 py-4">
              <Alert kind="error">
                <p className="font-semibold">Tài khoản ủng hộ đang trùng tài khoản trung gian</p>
                <p className="mt-1 text-xs leading-relaxed">
                  Vui lòng cấu hình tài khoản ủng hộ khác với tài khoản giữ tiền trung gian.
                </p>
              </Alert>
            </div>
          ) : !isConfigured || !qrUrl ? (
            <div className="w-full space-y-3 py-4">
              <Alert kind="info">
                <p className="font-semibold">Chưa cấu hình tài khoản nhận ủng hộ</p>
                <p className="mt-1 text-xs leading-relaxed">
                  Tài khoản nhận ủng hộ đang được cập nhật.
                </p>
              </Alert>
            </div>
          ) : (
            <>
              <div className="rounded-2xl border border-black/[0.06] bg-white p-3 dark:border-white/[0.08]">
                <img
                  src={qrUrl}
                  alt="Mã VietQR ủng hộ VAHA Market"
                  className="mx-auto h-auto w-60 max-w-full object-contain"
                />
              </div>

              <dl className="w-full divide-y divide-black/[0.06] rounded-2xl border border-black/[0.06] bg-white text-xs tabular-nums dark:divide-white/[0.08] dark:border-white/[0.08] dark:bg-black/40">
                <div className="flex items-center justify-between gap-2 px-3 py-2">
                  <dt className="text-neutral-500 dark:text-neutral-400">Ngân hàng</dt>
                  <dd className="font-medium text-neutral-900 dark:text-neutral-100">{SUPPORT_ACCOUNT.bankName}</dd>
                </div>
                <div className="flex items-center justify-between gap-2 px-3 py-2">
                  <dt className="text-neutral-500 dark:text-neutral-400">Số tài khoản</dt>
                  <dd className="flex items-center gap-1.5 font-mono font-medium text-neutral-900 dark:text-neutral-100">
                    <span>{SUPPORT_ACCOUNT.accountNo}</span>
                    <CopyButton value={SUPPORT_ACCOUNT.accountNo} label="Chép" />
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 px-3 py-2">
                  <dt className="text-neutral-500 dark:text-neutral-400">Chủ tài khoản</dt>
                  <dd className="font-medium text-neutral-900 dark:text-neutral-100">
                    {normalizeAccountName(SUPPORT_ACCOUNT.accountName)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 px-3 py-2">
                  <dt className="text-neutral-500 dark:text-neutral-400">Nội dung CK</dt>
                  <dd className="flex items-center gap-1.5 font-mono font-medium text-blue-700 dark:text-blue-400">
                    <span className="max-w-[160px] truncate">{transferContent}</span>
                    <CopyButton value={transferContent} label="Chép" />
                  </dd>
                </div>
              </dl>
            </>
          )}

          <div className="flex w-full flex-wrap items-center justify-center gap-3 border-t border-neutral-200 pt-3 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
            <Link to="/" className="font-medium text-blue-700 hover:underline dark:text-blue-400">
              Về trang chủ
            </Link>
            <span>·</span>
            <a href={GROUP_URL} target="_blank" rel="noopener noreferrer" className="hover:underline">
              Nhóm Facebook
            </a>
            <span>·</span>
            <a href={DISCORD_SERVER_URL} target="_blank" rel="noopener noreferrer" className="hover:underline">
              Discord
            </a>
          </div>
        </section>
      </div>
    </div>
  );
}
