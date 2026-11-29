import { Banknote, PackageCheck, ShieldCheck } from 'lucide-react';

const STEPS = [
  { icon: Banknote, num: '1', title: 'Chuyển khoản', sub: 'Sàn giữ tiền' },
  { icon: PackageCheck, num: '2', title: 'Nhận & kiểm tra', sub: 'Quay video 6 mặt' },
  { icon: ShieldCheck, num: '3', title: 'Xác nhận', sub: 'Sàn chuyển tiền' },
] as const;

export interface BuyerProtectionStepsProps {
  current?: 1 | 2 | 3;
  layout?: 'compact' | 'wide';
}

export default function BuyerProtectionSteps({ current, layout = 'compact' }: BuyerProtectionStepsProps) {
  const isWide = layout === 'wide';

  return (
    <div className="space-y-2.5">
      <ol
        className={`grid grid-cols-1 divide-y divide-black/[0.06] overflow-hidden rounded-2xl border border-black/[0.06] bg-white dark:divide-white/[0.08] dark:border-white/[0.08] dark:bg-black/40 ${
          isWide ? 'md:grid-cols-3 md:divide-x md:divide-y-0' : ''
        }`}
        aria-label="Quy trình trung gian 3 bước"
      >
        {STEPS.map(({ icon: Icon, num, title, sub }, i) => {
          const active = current === i + 1;
          return (
            <li
              key={num}
              className={`min-w-0 p-3.5 ${
                isWide
                  ? 'flex flex-wrap items-center justify-between gap-x-3 gap-y-1 md:block'
                  : 'flex flex-wrap items-center justify-between gap-x-3 gap-y-1'
              } ${active ? 'bg-[#0071E3]/[0.06] dark:bg-[#2997FF]/10' : ''}`}
            >
              <div className="flex items-center gap-2">
                <Icon
                  size={16}
                  strokeWidth={1.75}
                  className={active ? 'shrink-0 text-[#0071E3] dark:text-[#2997FF]' : 'shrink-0 text-[#86868B]'}
                />
                <span className="text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] sm:text-sm">
                  {num}. {title}
                </span>
              </div>
              <p className={`text-xs text-[#6E6E73] dark:text-[#86868B] ${isWide ? 'md:mt-1 md:pl-6' : ''}`}>
                {sub}
              </p>
            </li>
          );
        })}
      </ol>
      <p className="text-xs leading-relaxed text-[#6E6E73] dark:text-[#86868B]">
        Sàn giữ tiền an toàn đến khi người mua xác nhận nhận hàng ổn định hoặc có kết quả phân xử.
      </p>
    </div>
  );
}
