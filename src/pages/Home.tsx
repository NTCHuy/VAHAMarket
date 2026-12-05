import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Bell, Bookmark, Check, Loader2, Search, SlidersHorizontal, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { cldUrl } from '@/lib/cloudinary';
import { createSavedSearch } from '@/lib/lifecycle';
import { getErrorMessage } from '@/lib/errors';
import { BOX_STATUS_OPTIONS, CATEGORIES, CATEGORY_IDS, getCategory, LISTING_CONDITIONS } from '@/constants/categories';
import { PROVINCES } from '@/constants/provinces';
import { Alert } from '@/components/ui';
import { ListingGridSkeleton } from '@/components/Skeletons';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useAuth } from '@/context/AuthContext';
import { usePlatformSettings } from '@/context/PlatformSettingsContext';
import { useSavedListings } from '@/context/SavedListingsContext';
import { formatVND, getDisplayPrice } from '@/lib/money';
import { removeVietnameseTones } from '@/lib/vietqr';
import { RatingSummaryBadge } from '@/components/StarRating';
import type { Listing } from '@/types';

type ListingCardItem = Pick<
  Listing,
  'id' | 'title' | 'price' | 'original_price' | 'fee_payer' | 'condition' | 'category' | 'province' | 'ship_cod' | 'box_status' | 'images' | 'verification_image_url'
> & {
  profiles: {
    display_name: string;
    is_mod: boolean;
    facebook_url: string | null;
    seller_rating_avg: number;
    seller_rating_count: number;
  } | null;
};

const PAGE_SIZE = 24;
const COLUMNS =
  'id,title,price,original_price,fee_payer,condition,category,province,ship_cod,box_status,images,verification_image_url,profiles:profiles!listings_seller_id_fkey(display_name,is_mod,facebook_url,seller_rating_avg,seller_rating_count)';

type SortKey = 'new' | 'price_asc' | 'price_desc';
const SORTS: { id: SortKey; label: string }[] = [
  { id: 'new', label: 'Mới nhất' },
  { id: 'price_asc', label: 'Giá tăng dần' },
  { id: 'price_desc', label: 'Giá giảm dần' },
];

const QUICK_CATEGORIES: { id: string; label: string }[] = [
  { id: '', label: 'Tất cả' },
  { id: 'iem', label: 'IEM' },
  { id: 'over-ear', label: 'Chụp tai' },
  { id: 'dac-amp', label: 'DAC/Amp' },
  { id: 'cable-accessory', label: 'Dây & Phụ kiện' },
  { id: 'tws', label: 'Không dây' },
  { id: 'dap', label: 'Máy nghe nhạc' },
];

const QUICK_PRICE_RANGES: { id: string; label: string; min: string; max: string }[] = [
  { id: 'u1', label: 'Dưới 1tr', min: '', max: '1000000' },
  { id: '1to3', label: '1 – 3tr', min: '1000000', max: '3000000' },
  { id: '3to10', label: '3 – 10tr', min: '3000000', max: '10000000' },
  { id: '10p', label: 'Trên 10tr', min: '10000000', max: '' },
];

const POPULAR_KEYWORDS = ['Moondrop', 'Sennheiser', 'FiiO', 'Sony', 'Truthear', '7Hz'] as const;

const SHORT_CONDITION: Record<string, string> = {
  like_new: 'Như mới 99%',
  good: 'Tốt 90–98%',
  fair: 'Khá',
  for_parts: 'Xác / Linh kiện',
};

const VALID_CONDITIONS = new Set<string>(LISTING_CONDITIONS.map((c) => c.id));
const VALID_BOXES = new Set<string>(BOX_STATUS_OPTIONS.map((b) => b.id));
const VALID_CATEGORIES = new Set<string>(CATEGORY_IDS);
const VALID_SORTS = new Set<string>(SORTS.map((s) => s.id));

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const digitsOnly = (s: string) => s.replace(/\D/g, '').slice(0, 10);
const parsePositiveInt = (s: string): number | null => {
  if (!/^\d{1,10}$/.test(s)) return null;
  const n = parseInt(s, 10);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
};

export default function Home() {
  const { user, signIn } = useAuth();
  const { feeBp, feeCapVnd } = usePlatformSettings();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const rawCategory = params.get('category') ?? '';
  const category = VALID_CATEGORIES.has(rawCategory) ? rawCategory : '';
  const province = params.get('province') ?? '';
  const rawCondition = params.get('condition') ?? '';
  const condition = VALID_CONDITIONS.has(rawCondition) ? rawCondition : '';
  const rawBox = params.get('box') ?? '';
  const box = VALID_BOXES.has(rawBox) ? rawBox : '';
  const min = digitsOnly(params.get('min') ?? '');
  const max = digitsOnly(params.get('max') ?? '');
  const rawSort = params.get('sort') ?? 'new';
  const sort: SortKey = VALID_SORTS.has(rawSort) ? (rawSort as SortKey) : 'new';

  const activeCategoryObj = category ? getCategory(category) : undefined;
  const hasSecondaryQuery = Boolean(q || province || condition || box || min || max || sort !== 'new');
  useDocumentTitle(
    activeCategoryObj && !hasSecondaryQuery
      ? `${activeCategoryObj.label} cũ giá tốt`
      : q
        ? `Tìm kiếm "${q}"`
        : null,
    {
      description:
        activeCategoryObj && !hasSecondaryQuery
          ? `Mua bán ${activeCategoryObj.label.toLowerCase()} cũ (${activeCategoryObj.description}) qua trung gian 0% phí tại VAHA Market. Giữ tiền an toàn, thanh toán VietQR tự động.`
          : undefined,
      canonicalPath: activeCategoryObj && !hasSecondaryQuery ? `/?category=${encodeURIComponent(category)}` : '/',
      noindex: hasSecondaryQuery,
    },
  );

  const [searchText, setSearchText] = useState(q);
  const [minText, setMinText] = useState(min);
  const [maxText, setMaxText] = useState(max);
  const [showMoreFilters, setShowMoreFilters] = useState(false);

  // Đồng bộ lại ô nhập liệu khi URL thay đổi từ bên ngoài (Back/Forward, bấm logo, link từ Săn kèo)
  useEffect(() => {
    setSearchText(q);
  }, [q]);
  useEffect(() => {
    setMinText(min);
  }, [min]);
  useEffect(() => {
    setMaxText(max);
  }, [max]);

  const setParam = useCallback(
    (key: string, value: string) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value && !(key === 'sort' && value === 'new')) next.set(key, value);
          else next.delete(key);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  useEffect(() => {
    const t = setTimeout(() => {
      if (searchText.trim() !== q) setParam('q', searchText.trim());
    }, 400);
    return () => clearTimeout(t);
  }, [searchText, q, setParam]);

  useEffect(() => {
    const t = setTimeout(() => {
      if (minText !== min) setParam('min', minText);
      if (maxText !== max) setParam('max', maxText);
    }, 600);
    return () => clearTimeout(t);
  }, [minText, maxText, min, max, setParam]);

  const [items, setItems] = useState<ListingCardItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [alertState, setAlertState] = useState<{
    key: string;
    status: 'saving' | 'saved' | 'error';
    msg?: string;
  } | null>(null);
  const requestId = useRef(0);

  const fetchPage = useCallback(
    async (offset: number) => {
      let query = supabase
        .from('listings')
        .select(COLUMNS, { count: 'exact' })
        .eq('status', 'active');

      if (q) query = query.ilike('search_text', `%${escapeLike(removeVietnameseTones(q).toLowerCase())}%`);
      if (category) query = query.eq('category', category);
      if (province) query = query.eq('province', province);
      if (condition) query = query.eq('condition', condition);
      if (box) query = query.eq('box_status', box);
      const minVal = parsePositiveInt(min);
      const maxVal = parsePositiveInt(max);
      if (minVal !== null) query = query.gte('price', minVal);
      if (maxVal !== null) query = query.lte('price', maxVal);

      if (sort === 'price_asc') query = query.order('price', { ascending: true }).order('id', { ascending: false });
      else if (sort === 'price_desc') query = query.order('price', { ascending: false }).order('id', { ascending: false });
      else query = query.order('bumped_at', { ascending: false }).order('id', { ascending: false });

      return query.range(offset, offset + PAGE_SIZE - 1);
    },
    [q, category, province, condition, box, min, max, sort],
  );

  useEffect(() => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    fetchPage(0).then(({ data, count, error: err }) => {
      if (id !== requestId.current) return;
      if (err) setError(getErrorMessage(err));
      else {
        setItems((data ?? []) as unknown as ListingCardItem[]);
        setTotal(count ?? 0);
      }
      setLoading(false);
    });
  }, [fetchPage]);

  const loadMore = async () => {
    const id = requestId.current;
    setLoadingMore(true);
    const { data, error: err } = await fetchPage(items.length);
    if (id !== requestId.current) return;
    if (err) setError(getErrorMessage(err));
    else setItems((prev) => [...prev, ...((data ?? []) as unknown as ListingCardItem[])]);
    setLoadingMore(false);
  };

  const applyPriceRange = (nextMin: string, nextMax: string) => {
    const isSame = min === nextMin && max === nextMax;
    const finalMin = isSame ? '' : nextMin;
    const finalMax = isSame ? '' : nextMax;
    setMinText(finalMin);
    setMaxText(finalMax);
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (finalMin) next.set('min', finalMin);
        else next.delete('min');
        if (finalMax) next.set('max', finalMax);
        else next.delete('max');
        return next;
      },
      { replace: true },
    );
  };

  const extraFilterCount = [condition, box, min, max].filter(Boolean).length;
  const activeFilters = [category, province, condition, box, min, max].filter(Boolean).length;
  const clearFilters = () => {
    setMinText('');
    setMaxText('');
    setParams(
      (prev) => {
        const next = new URLSearchParams();
        const keep = prev.get('q');
        if (keep) next.set('q', keep);
        return next;
      },
      { replace: true },
    );
  };

  return (
    <div className="space-y-6">
      {/* Tiêu đề tối giản phong cách Apple Store */}
      <header className="space-y-2 pb-1">
        <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7] sm:text-3xl">
          VAHA Market
        </h1>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-sm text-[#6E6E73] dark:text-[#86868B]">
          <p className="leading-relaxed">
            Sàn trung gian âm thanh <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">0% phí</span> của cộng đồng ·{' '}
            <span className="tabular-nums">{total} sản phẩm đang mở bán</span>
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium">
            <Link to="/transparency" className="transition-colors hover:text-[#0071E3] hover:underline dark:hover:text-[#2997FF]">
              Minh bạch
            </Link>
            <Link to="/support" className="transition-colors hover:text-[#0071E3] hover:underline dark:hover:text-[#2997FF]">
              Ủng hộ
            </Link>
            <Link to="/terms" className="transition-colors hover:text-[#0071E3] hover:underline dark:hover:text-[#2997FF]">
              Điều khoản
            </Link>
          </div>
        </div>
      </header>

      {/* Thanh tìm kiếm & bộ lọc tinh gọn */}
      <section className="space-y-3.5" aria-label="Tìm kiếm và bộ lọc">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full min-w-0 sm:min-w-[240px] sm:flex-1">
            <Search size={16} strokeWidth={1.75} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#86868B]" />
            <input
              type="search"
              className="input h-10 rounded-full pl-10 pr-4"
              placeholder="Tìm tai nghe, DAC/Amp, thương hiệu..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              aria-label="Tìm kiếm sản phẩm"
            />
          </div>

          <select
            className="input h-10 min-w-0 flex-1 rounded-full px-4 sm:w-auto sm:flex-none sm:min-w-[145px]"
            value={province}
            onChange={(e) => setParam('province', e.target.value)}
            aria-label="Khu vực"
          >
            <option value="">Mọi khu vực</option>
            {PROVINCES.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>

          <select
            className="input h-10 min-w-0 flex-1 rounded-full px-4 sm:w-auto sm:flex-none sm:min-w-[135px]"
            value={sort}
            onChange={(e) => setParam('sort', e.target.value)}
            aria-label="Sắp xếp"
          >
            {SORTS.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>

          <button
            type="button"
            className={`btn-secondary h-10 px-4 text-xs ${extraFilterCount > 0 ? 'border-[#0071E3] text-[#0071E3] dark:border-[#2997FF] dark:text-[#2997FF]' : ''}`}
            onClick={() => setShowMoreFilters((v) => !v)}
            aria-expanded={showMoreFilters}
          >
            <SlidersHorizontal size={15} strokeWidth={1.75} />
            Bộ lọc{extraFilterCount > 0 ? ` (${extraFilterCount})` : ''}
          </button>

          {activeFilters > 0 && (
            <button type="button" className="btn-ghost h-10 px-3 text-xs" onClick={clearFilters}>
              <X size={14} strokeWidth={1.75} /> Xóa lọc
            </button>
          )}
        </div>

        {/* Dải nút lọc danh mục: trượt ngang gọn gàng trên mobile như Apple Store */}
        <div className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-0.5 sm:mx-0 sm:flex-wrap sm:px-0 sm:pb-0">
          {QUICK_CATEGORIES.map((c) => {
            const active = category === c.id;
            return (
              <button
                key={c.id || 'all'}
                type="button"
                onClick={() => setParam('category', c.id)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#000000]'
                    : 'bg-[#F5F5F7] text-[#1D1D1F] hover:bg-[#ECECF0] dark:bg-[#161617] dark:text-[#F5F5F7] dark:hover:bg-[#2A2A2D]'
                }`}
              >
                {c.label}
              </button>
            );
          })}
          <select
            className="h-[30px] shrink-0 rounded-full border border-black/[0.08] bg-white px-3 text-xs text-[#6E6E73] focus:border-[#0071E3] dark:border-white/[0.10] dark:bg-[#161617] dark:text-[#A1A1A6] dark:focus:border-[#2997FF]"
            value={QUICK_CATEGORIES.some((c) => c.id === category) ? '' : category}
            onChange={(e) => setParam('category', e.target.value)}
            aria-label="Danh mục khác"
          >
            <option value="">Danh mục khác...</option>
            {CATEGORIES.filter((c) => !QUICK_CATEGORIES.some((q) => q.id === c.id)).map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
        </div>

        {/* Lọc nhanh tầm giá & từ khóa phổ biến */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs">
          <div className="no-scrollbar -mx-4 flex items-center gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
            <span className="shrink-0 text-[#6E6E73] dark:text-[#86868B]">Tầm giá:</span>
            {QUICK_PRICE_RANGES.map((r) => {
              const active = min === r.min && max === r.max;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => applyPriceRange(r.min, r.max)}
                  className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium tabular-nums transition-colors ${
                    active
                      ? 'border-[#0071E3]/30 bg-[#0071E3]/10 text-[#0071E3] dark:border-[#2997FF]/35 dark:bg-[#2997FF]/15 dark:text-[#2997FF]'
                      : 'border-black/[0.06] bg-white text-[#6E6E73] hover:text-[#1D1D1F] dark:border-white/[0.08] dark:bg-[#161617] dark:text-[#A1A1A6] dark:hover:text-[#F5F5F7]'
                  }`}
                >
                  {r.label}
                </button>
              );
            })}
          </div>
          {!q && (
            <div className="hidden flex-wrap items-center gap-1.5 sm:flex">
              <span className="text-black/[0.15] dark:text-white/[0.15]">|</span>
              <span className="text-[#6E6E73] dark:text-[#86868B]">Tìm nhanh:</span>
              {POPULAR_KEYWORDS.map((kw) => (
                <button
                  key={kw}
                  type="button"
                  onClick={() => {
                    setSearchText(kw);
                    setParam('q', kw);
                  }}
                  className="rounded-full px-2.5 py-1 text-xs text-[#6E6E73] transition-colors hover:bg-black/[0.05] hover:text-[#1D1D1F] dark:text-[#A1A1A6] dark:hover:bg-white/[0.08] dark:hover:text-[#F5F5F7]"
                >
                  {kw}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Bộ lọc mở rộng (tình trạng, hộp, khoảng giá) */}
        {showMoreFilters && (
          <div className="card grid grid-cols-2 gap-3 p-4 sm:grid-cols-4">
            <select className="input h-9 text-xs" value={condition} onChange={(e) => setParam('condition', e.target.value)} aria-label="Tình trạng">
              <option value="">Mọi tình trạng</option>
              {LISTING_CONDITIONS.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
            <select className="input h-9 text-xs" value={box} onChange={(e) => setParam('box', e.target.value)} aria-label="Hộp & phụ kiện">
              <option value="">Mọi hộp / phụ kiện</option>
              {BOX_STATUS_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>{o.label}</option>
              ))}
            </select>
            <input
              className="input h-9 text-xs tabular-nums"
              inputMode="numeric"
              placeholder="Giá từ (₫)"
              value={minText ? new Intl.NumberFormat('vi-VN').format(parseInt(minText, 10)) : ''}
              onChange={(e) => setMinText(digitsOnly(e.target.value))}
              aria-label="Giá tối thiểu"
            />
            <input
              className="input h-9 text-xs tabular-nums"
              inputMode="numeric"
              placeholder="Giá đến (₫)"
              value={maxText ? new Intl.NumberFormat('vi-VN').format(parseInt(maxText, 10)) : ''}
              onChange={(e) => setMaxText(digitsOnly(e.target.value))}
              aria-label="Giá tối đa"
            />
          </div>
        )}
      </section>

      {/* Thanh theo dõi từ khóa nhanh khi người dùng đang tìm kiếm */}
      {q.trim().length >= 2 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#0071E3]/15 bg-[#0071E3]/[0.05] px-4 py-3 text-xs dark:border-[#2997FF]/20 dark:bg-[#2997FF]/10">
          <span className="text-[#1D1D1F] dark:text-[#F5F5F7]">
            Muốn nhận thông báo tự động khi có tin mới khớp{' '}
            <strong className="font-semibold">&ldquo;{q.trim()}&rdquo;</strong>?
          </span>
          {(() => {
            const currentKey = `${q.trim()}|${category}|${province}|${max}`;
            const savedHere = alertState?.key === currentKey && alertState.status === 'saved';
            const savingHere = alertState?.key === currentKey && alertState.status === 'saving';
            const errorHere = alertState?.key === currentKey && alertState.status === 'error';

            if (savedHere) {
              return (
                <Link
                  to="/alerts"
                  className="inline-flex items-center gap-1 font-semibold text-[#0071E3] hover:underline dark:text-[#2997FF]"
                >
                  <Check size={13} /> Đã lưu từ khóa · Quản lý
                </Link>
              );
            }

            return (
              <div className="flex items-center gap-2">
                {errorHere && alertState?.msg && (
                  <span className="text-red-600 dark:text-red-400">{alertState.msg}</span>
                )}
                <button
                  type="button"
                  disabled={savingHere}
                  onClick={async () => {
                    if (!user) {
                      void signIn();
                      return;
                    }
                    setAlertState({ key: currentKey, status: 'saving' });
                    try {
                      await createSavedSearch({
                        keyword: q.trim(),
                        category: category || undefined,
                        province: province || undefined,
                        maxPrice: parsePositiveInt(max),
                      });
                      setAlertState({ key: currentKey, status: 'saved' });
                    } catch (err) {
                      setAlertState({
                        key: currentKey,
                        status: 'error',
                        msg: getErrorMessage(err),
                      });
                    }
                  }}
                  className="btn-secondary h-8 px-3 text-xs font-medium"
                >
                  {savingHere ? <Loader2 size={12} className="animate-spin" /> : <Bell size={12} />}
                  {user ? 'Theo dõi từ khóa này' : 'Đăng nhập để theo dõi'}
                </button>
              </div>
            );
          })()}
        </div>
      )}

      {/* Danh sách sản phẩm */}
      <section aria-label="Danh sách sản phẩm đang bán">
        {loading ? (
          <ListingGridSkeleton count={8} />
        ) : error ? (
          <Alert kind="error">{error}</Alert>
        ) : items.length === 0 ? (
          <div className="card px-4 py-14 text-center text-sm text-[#6E6E73] dark:text-[#86868B]">
            {q || activeFilters ? 'Không tìm thấy sản phẩm phù hợp.' : 'Chưa có sản phẩm nào đang bán.'}
          </div>
        ) : (
          <>
            <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-6 lg:grid-cols-4">
              {items.map((l) => (
                <ListingCard key={l.id} listing={l} feeBp={feeBp} feeCapVnd={feeCapVnd} />
              ))}
            </ul>

            {items.length < total && (
              <div className="mt-8 flex justify-center">
                <button type="button" className="btn-secondary px-6" onClick={loadMore} disabled={loadingMore}>
                  {loadingMore && <Loader2 size={15} strokeWidth={1.75} className="animate-spin" />}
                  Xem thêm ({total - items.length} sản phẩm)
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

function ListingCard({ listing: l, feeBp, feeCapVnd }: { listing: ListingCardItem; feeBp: number; feeCapVnd: number }) {
  const isMod = l.profiles?.is_mod ?? false;
  const { isSaved, toggleSave } = useSavedListings();
  const saved = isSaved(l.id);
  const dp = getDisplayPrice(l, { isMod, globalBp: feeBp, feeCapVnd });
  const condTag = l.box_status === 'full' ? `${SHORT_CONDITION[l.condition] ?? l.condition} · Đủ hộp` : (SHORT_CONDITION[l.condition] ?? l.condition);

  return (
    <li className="min-w-0">
      <Link
        to={`/listing/${l.id}`}
        className="card group flex h-full flex-col overflow-hidden transition-colors duration-300 hover:border-black/[0.14] dark:hover:border-white/[0.18]"
      >
        {/* Khung ảnh 4:3 thoáng sạch, không dán nhãn chồng lên ảnh */}
        <div className="relative aspect-[4/3] w-full shrink-0 overflow-hidden bg-white dark:bg-[#0A0A0C]">
          {l.images[0] && (
            <img
              src={cldUrl(l.images[0].url, { width: 520, height: 390, crop: 'fill' })}
              alt={l.title}
              loading="lazy"
              className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
            />
          )}
          <button
            type="button"
            aria-label={saved ? 'Bỏ lưu tin' : 'Lưu tin'}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              void toggleSave(l.id);
            }}
            className={`absolute right-2.5 top-2.5 inline-flex h-8 w-8 items-center justify-center rounded-full backdrop-blur-md transition-colors ${
              saved
                ? 'bg-[#0071E3] text-white'
                : 'bg-white/80 text-[#1D1D1F] hover:bg-white dark:bg-black/55 dark:text-white dark:hover:bg-black/75'
            }`}
          >
            <Bookmark size={14} strokeWidth={1.9} className={saved ? 'fill-current' : ''} />
          </button>
        </div>

        {/* Thân thẻ tối giản: Tiêu đề + Giá + Tình trạng + Người bán */}
        <div className="flex flex-1 flex-col p-3.5 sm:p-4">
          <p className="line-clamp-2 min-h-[2.5rem] text-sm font-semibold leading-snug tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7]">
            {l.title}
          </p>

          <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 tabular-nums">
            <span className="text-[15px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] sm:text-base">
              {formatVND(dp.display)}
            </span>
            {dp.strike && (
              <span className="text-xs text-[#86868B] line-through">
                {formatVND(dp.strike)}
              </span>
            )}
          </div>

          <p className="mt-1.5 mb-3 truncate text-xs text-[#6E6E73] dark:text-[#86868B]">
            {condTag}
          </p>

          <div className="mt-auto flex items-center justify-between gap-2 border-t border-black/[0.06] pt-3 text-[11px] text-[#6E6E73] dark:border-white/[0.08] dark:text-[#86868B] sm:text-xs">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="min-w-0 truncate font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                {l.profiles?.display_name ?? 'Thành viên VAHA'}
              </span>
              <RatingSummaryBadge
                avg={l.profiles?.seller_rating_avg}
                count={l.profiles?.seller_rating_count}
                compact
              />
            </div>
            <span className="max-w-[40%] shrink-0 truncate text-right">{l.province ?? 'Toàn quốc'}</span>
          </div>
        </div>
      </Link>
    </li>
  );
}
