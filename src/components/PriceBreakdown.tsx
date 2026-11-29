import { formatVND } from '@/lib/money';
import type { FeePayer } from '@/constants/fees';

interface Props {
  listPrice: number;
  buyerFee: number;
  total: number;
  feePayer: FeePayer;
  feeRateBp: number;
  waivedReason?: string;
  isFeeCapped?: boolean;
  feeCapVnd?: number;
  feeSavedAmount?: number;
}

export default function PriceBreakdown({
  listPrice,
  buyerFee,
  total,
  feePayer,
  feeRateBp,
  waivedReason,
  isFeeCapped,
  feeCapVnd,
  feeSavedAmount,
}: Props) {
  const ratePct = (feeRateBp / 100).toFixed(feeRateBp % 100 === 0 ? 0 : 2);
  const feeLabel =
    feeRateBp <= 0
      ? `Miễn phí (0%)${waivedReason ? ` · ${waivedReason}` : ''}`
      : feePayer === 'SELLER' || buyerFee <= 0
        ? 'Miễn phí (Người bán chịu)'
        : `${formatVND(buyerFee)} (${ratePct}%${feePayer === 'SPLIT' ? ' chia đôi' : ''})`;

  return (
    <dl className="divide-y divide-black/[0.06] rounded-2xl border border-black/[0.06] bg-white text-sm tabular-nums dark:divide-white/[0.08] dark:border-white/[0.08] dark:bg-black/40">
      <div className="flex justify-between gap-3 px-4 py-2.5">
        <dt className="text-[#6E6E73] dark:text-[#86868B]">Giá sản phẩm</dt>
        <dd className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{formatVND(listPrice)}</dd>
      </div>
      <div className="flex justify-between gap-3 px-4 py-2.5">
        <dt className="text-[#6E6E73] dark:text-[#86868B]">Phí trung gian</dt>
        <dd className="text-right font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
          <div>{feeLabel}</div>
          {isFeeCapped && feeCapVnd && feeCapVnd > 0 && (
            <div className="text-[11px] font-normal text-[#6E6E73] dark:text-[#86868B]">
              Áp trần phí tối đa {formatVND(feeCapVnd)}
              {feeSavedAmount && feeSavedAmount > 0 ? ` (tiết kiệm ${formatVND(feeSavedAmount)})` : ''}
            </div>
          )}
        </dd>
      </div>
      <div className="flex justify-between gap-3 px-4 py-3">
        <dt className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">Tổng thanh toán</dt>
        <dd className="text-base font-semibold tracking-[-0.02em] text-[#0071E3] dark:text-[#2997FF]">{formatVND(total)}</dd>
      </div>
    </dl>
  );
}
