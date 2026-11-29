import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, ShieldAlert, X } from 'lucide-react';

export const SELLER_TERMS_STORAGE_KEY = 'vaha_seller_terms_accepted_v1';

export function hasAcceptedSellerTerms(): boolean {
  try {
    return sessionStorage.getItem(SELLER_TERMS_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function acceptSellerTerms(): void {
  try {
    sessionStorage.setItem(SELLER_TERMS_STORAGE_KEY, 'true');
  } catch {
    // ignore storage errors
  }
}

const RULES = [
  {
    num: '01',
    title: 'Định danh chính chủ',
    body: 'Tên chủ tài khoản ngân hàng phải khớp tên Facebook cá nhân để được giải ngân. Đường dẫn Facebook và tài khoản ngân hàng tự động khóa khi đang có tin mở hoặc đơn chưa xong.',
  },
  {
    num: '02',
    title: 'Ảnh xác thực & Video đóng gói',
    body: 'Tin mới cần ảnh sản phẩm kèm giấy viết tay ghi "VAHA + Ngày + Tên Facebook". Khi gửi hàng phải quay video kiểm tra và đóng gói đủ 6 mặt. Cấm kéo giao dịch ra ngoài sàn.',
  },
  {
    num: '03',
    title: 'Miễn phí trung gian 0%',
    body: 'Sàn phi lợi nhuận, không thu phí giao dịch. Người bán nhận đủ 100% giá bán, người mua trả đúng giá niêm yết.',
  },
  {
    num: '04',
    title: 'Xử lý vi phạm & Lừa đảo',
    body: '3 lần cảnh báo sẽ tự khóa vĩnh viễn và đưa thông tin vào danh sách đen. Hành vi lừa đảo sẽ bị chuyển đầy đủ dữ liệu định danh cho Công an theo Điều 174 & 175 Bộ luật Hình sự 2015.',
  },
] as const;

interface Props {
  open: boolean;
  onAccept: () => void;
  onCancel: () => void;
}

export default function SellerTermsModal({ open, onAccept, onCancel }: Props) {
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (!open) {
      setChecked(false);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;

  const handleConfirm = () => {
    if (!checked) return;
    acceptSellerTerms();
    onAccept();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="seller-terms-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 backdrop-blur-md sm:p-4"
      onClick={onCancel}
    >
      <div
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-black/[0.08] bg-[#FBFBFD] dark:border-white/[0.10] dark:bg-[#161617]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-black/[0.06] px-5 py-4 dark:border-white/[0.08] sm:px-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[#1D1D1F] dark:text-[#F5F5F7]">
              <ShieldAlert size={18} strokeWidth={1.75} className="shrink-0 text-[#0071E3] dark:text-[#2997FF]" />
              <h2 id="seller-terms-title" className="text-base font-semibold tracking-[-0.03em]">
                Quy định trước khi đăng bán
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-[#6E6E73] dark:text-[#86868B]">
              Tóm tắt quy định bắt buộc dành cho người bán.
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Đóng"
            className="btn-ghost h-8 w-8 shrink-0 px-0"
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>

        <div className="divide-y divide-black/[0.06] border-b border-black/[0.06] dark:divide-white/[0.08] dark:border-white/[0.08]">
          {RULES.map((rule) => (
            <div key={rule.num} className="flex gap-3 px-5 py-3.5 sm:px-6">
              <span className="mt-0.5 shrink-0 font-mono text-xs font-semibold tabular-nums text-[#86868B]">
                {rule.num}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">{rule.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-[#6E6E73] dark:text-[#A1A1A6]">{rule.body}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-4 px-5 py-4 sm:px-6">
          <Link
            to="/terms"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0071E3] hover:underline dark:text-[#2997FF]"
          >
            Xem toàn bộ Điều khoản sử dụng
            <ExternalLink size={13} strokeWidth={1.75} />
          </Link>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-black/[0.06] bg-white p-3.5 text-xs leading-relaxed text-[#1D1D1F] dark:border-white/[0.08] dark:bg-black/40 dark:text-[#F5F5F7]">
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-black/20 accent-[#0071E3] dark:border-white/20"
            />
            <span>Tôi đã đọc và đồng ý tuân thủ quy định trên VAHA Market.</span>
          </label>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={onCancel} className="btn-secondary">
              Quay lại
            </button>
            <button type="button" disabled={!checked} onClick={handleConfirm} className="btn-primary">
              Đồng ý &amp; Đăng bán
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
