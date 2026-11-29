interface PriceTagProps {
  display: number;
  strike?: number | null;
  percent?: number;
  feePromo?: boolean;
  note?: string;
  size?: 'md' | 'lg';
}

const vnd = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 });

export default function PriceTag({ display, strike, percent = 0, feePromo = false, note, size = 'md' }: PriceTagProps) {
  const lg = size === 'lg';
  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 tabular-nums">
        <span className={`${lg ? 'text-2xl sm:text-3xl tracking-[-0.03em]' : 'text-base tracking-[-0.02em]'} font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]`}>
          {vnd.format(display)}
        </span>
        {strike ? (
          <>
            <span className={`${lg ? 'text-base' : 'text-xs'} text-[#86868B] line-through`}>
              {vnd.format(strike)}
            </span>
            {percent > 0 && (
              <span className="text-xs font-medium text-[#0071E3] dark:text-[#2997FF]">
                Giảm {percent}%
              </span>
            )}
          </>
        ) : null}
      </div>
      {(feePromo || note) && (
        <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-[#6E6E73] dark:text-[#86868B]">
          {feePromo && (
            <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">Ưu đãi phí sàn</span>
          )}
          {feePromo && note && <span>·</span>}
          {note && <span>{note}</span>}
        </p>
      )}
    </div>
  );
}
