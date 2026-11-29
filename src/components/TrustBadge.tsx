import { Link } from 'react-router-dom';
import { ExternalLink, Heart, ShieldCheck } from 'lucide-react';
import { DISCORD_SERVER_URL, GROUP_URL } from '@/constants/links';

const linkCls =
  'inline-flex items-center gap-1 text-xs font-medium text-[#6E6E73] transition-colors hover:text-[#0071E3] hover:underline dark:text-[#A1A1A6] dark:hover:text-[#2997FF]';

export default function TrustBadge({ compact = false }: { compact?: boolean }) {
  return (
    <div className="space-y-2">
      <p className={`flex items-start gap-2 ${compact ? 'text-xs' : 'text-sm'} leading-relaxed text-[#6E6E73] dark:text-[#A1A1A6]`}>
        <ShieldCheck size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-[#0071E3] dark:text-[#2997FF]" />
        <span>
          <strong className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">VAHA Market</strong> — Sàn trung gian 0% phí của Hội người Việt nghiện tai nghe, vận hành phi lợi nhuận.
        </span>
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pl-6">
        <a href={GROUP_URL} target="_blank" rel="noopener noreferrer" className={linkCls}>
          Nhóm Facebook <ExternalLink size={12} strokeWidth={1.75} />
        </a>
        <a href={DISCORD_SERVER_URL} target="_blank" rel="noopener noreferrer" className={linkCls}>
          Discord hỗ trợ <ExternalLink size={12} strokeWidth={1.75} />
        </a>
        <Link to="/transparency" className={linkCls}>
          Minh bạch
        </Link>
        <Link to="/support" className={linkCls}>
          <Heart size={12} strokeWidth={1.75} /> Ủng hộ sàn
        </Link>
        <Link to="/terms" className={linkCls}>
          Điều khoản
        </Link>
      </div>
    </div>
  );
}
