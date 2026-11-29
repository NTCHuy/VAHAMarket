import { ShieldCheck } from 'lucide-react';

export default function ModBadge({ full = false }: { full?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[#0071E3]/20 bg-[#0071E3]/[0.08] px-2.5 py-0.5 text-xs font-medium text-[#0071E3] dark:border-[#2997FF]/25 dark:bg-[#2997FF]/15 dark:text-[#2997FF]">
      <ShieldCheck className="h-3 w-3" /> {full ? 'Điều hành viên' : 'Mod'}
    </span>
  );
}
