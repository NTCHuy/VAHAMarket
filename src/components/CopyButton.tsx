import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  }
}

export default function CopyButton({ value, label = 'Chép' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);

  return (
    <button
      type="button"
      onClick={async () => setCopied(await copyText(value))}
      className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-2.5 py-1 text-xs font-medium text-[#6E6E73] transition-colors hover:border-black/[0.15] hover:text-[#1D1D1F] dark:border-white/[0.10] dark:bg-[#1D1D1F] dark:text-[#A1A1A6] dark:hover:bg-[#2A2A2D] dark:hover:text-[#F5F5F7]"
      aria-label={`${label}: ${value}`}
    >
      {copied ? <Check className="h-3.5 w-3.5 text-[#0071E3] dark:text-[#2997FF]" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? 'Đã chép' : label}
    </button>
  );
}
