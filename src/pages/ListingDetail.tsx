import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  BadgeCheck,
  Ban,
  Bookmark,
  Check,
  Copy,
  Eye,
  Flag,
  MessageSquare,
  Share2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  MapPin,
  ShieldCheck,
  Store,
  Tag,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useSavedListings } from '@/context/SavedListingsContext';
import { supabase } from '@/lib/supabase';
import { cldUrl } from '@/lib/cloudinary';
import { calcFees, formatVND, getDisplayPrice } from '@/lib/money';
import { getSellerFacebook } from '@/lib/orders';
import { getListingAcceptedOffer, startOrGetConversation } from '@/lib/chat';
import { getErrorMessage } from '@/lib/errors';
import { isUuid, safeCloudinaryUrl, safeHttpUrl } from '@/lib/url';
import { getBoxStatusLabel, getCategory, getConditionLabel } from '@/constants/categories';
import { Alert, Avatar } from '@/components/ui';
import { ListingDetailSkeleton } from '@/components/Skeletons';
import { SITE_URL, useDocumentTitle } from '@/hooks/useDocumentTitle';
import BuyDialog from '@/components/BuyDialog';
import BuyerProtectionSteps from '@/components/BuyerProtectionSteps';
import ModBadge from '@/components/ModBadge';
import PriceBreakdown from '@/components/PriceBreakdown';
import PriceTag from '@/components/PriceTag';
import ReportListingModal from '@/components/ReportListingModal';
import { RatingSummaryBadge } from '@/components/StarRating';
import { usePlatformSettings } from '@/context/PlatformSettingsContext';
import type { Listing, PriceOffer, Profile } from '@/types';

const ListingModerationModal = lazy(() => import('./admin/ListingModerationModal'));
const MemberDetailModal = lazy(() => import('./admin/MemberDetailModal'));

const PUBLIC_LISTING_COLUMNS =
  'id,seller_id,title,description,price,original_price,fee_payer,category,condition,brand,province,box_status,ship_cod,images,bank_account_id,status,verification_image_url,approved_at,reviewed_at,bumped_at,bump_count,expires_at,expired_at,created_at,updated_at';
const AUTH_LISTING_COLUMNS = `${PUBLIC_LISTING_COLUMNS},moderation_note,rejection_reason,reviewed_by`;
const PUBLIC_PROFILE_COLUMNS =
  'id,display_name,avatar_url,bio,sold_count,bought_count,is_mod,facebook_url,is_banned,seller_rating_avg,seller_rating_count,created_at,updated_at';
const AUTH_PROFILE_COLUMNS = `${PUBLIC_PROFILE_COLUMNS},warning_count,banned_at,ban_reason`;

const STATUS_TEXT: Partial<Record<Listing['status'], string>> = {
  pending_review: 'Tin đang chờ duyệt, chưa hiển thị công khai.',
  rejected: 'Tin chưa được duyệt. Bấm "Sửa tin" để xem lý do và gửi lại.',
  draft: 'Tin nháp, chỉ mình bạn thấy.',
  hidden: 'Tin đang ẩn, chỉ mình bạn thấy.',
};

export default function ListingDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, isAdmin, signIn } = useAuth();
  const { isSaved, toggleSave } = useSavedListings();
  const { feeBp, feeCapVnd } = usePlatformSettings();
  const [listing, setListing] = useState<Listing | null>(null);
  const [seller, setSeller] = useState<Profile | null>(null);
  const [facebook, setFacebook] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [galleryTab, setGalleryTab] = useState<'product' | 'verification'>('product');
  const [active, setActive] = useState(0);
  const [lightbox, setLightbox] = useState<number | null>(null);
  const [buyOpen, setBuyOpen] = useState(false);
  const [acceptedOffer, setAcceptedOffer] = useState<PriceOffer | null>(null);
  const [useAcceptedOfferInBuy, setUseAcceptedOfferInBuy] = useState(false);
  const [chatBusy, setChatBusy] = useState<'chat' | 'offer' | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [copiedMode, setCopiedMode] = useState<'link' | 'snippet' | null>(null);
  const [adminModMode, setAdminModMode] = useState<'remove' | 'delete' | null>(null);
  const [inspectSellerId, setInspectSellerId] = useState<string | null>(null);
  const [adminNotice, setAdminNotice] = useState<string | null>(null);
  const [related, setRelated] = useState<Pick<Listing, 'id' | 'title' | 'price' | 'province' | 'condition' | 'images'>[]>([]);

  const isSignedIn = Boolean(user);

  useEffect(() => {
    if (!id) return;
    if (!isUuid(id)) {
      setListing(null);
      setSeller(null);
      setAcceptedOffer(null);
      setUseAcceptedOfferInBuy(false);
      setLightbox(null);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    setError(null);
    setGalleryTab('product');
    setActive(0);
    setLightbox(null);
    setAcceptedOffer(null);
    setUseAcceptedOfferInBuy(false);
    setSeller(null);
    (async () => {
      try {
        const res = await supabase
          .from('listings')
          .select(isSignedIn ? AUTH_LISTING_COLUMNS : PUBLIC_LISTING_COLUMNS)
          .eq('id', id)
          .maybeSingle();
        if (res.error) throw res.error;
        const l = res.data as Listing | null;
        if (!alive) return;
        setListing(l);
        if (l) {
          const [p, fb, rel] = await Promise.all([
            supabase
              .from('profiles')
              .select(isSignedIn ? AUTH_PROFILE_COLUMNS : PUBLIC_PROFILE_COLUMNS)
              .eq('id', l.seller_id)
              .maybeSingle(),
            getSellerFacebook(l.seller_id),
            supabase
              .from('listings')
              .select('id,title,price,province,condition,images')
              .eq('status', 'active')
              .eq('category', l.category)
              .neq('id', l.id)
              .order('bumped_at', { ascending: false })
              .limit(4),
          ]);
          if (!alive) return;
          setSeller((p.data as Profile | null) ?? null);
          setFacebook(fb);
          setRelated((rel.data ?? []) as Pick<Listing, 'id' | 'title' | 'price' | 'province' | 'condition' | 'images'>[]);
        }
      } catch (e) {
        if (alive) setError(getErrorMessage(e));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [id, isSignedIn]);

  useEffect(() => {
    if (lightbox === null || !listing || listing.images.length === 0) return;
    const count = listing.images.length;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightbox(null);
      else if (e.key === 'ArrowRight') setLightbox((i) => (i === null ? i : (i + 1) % count));
      else if (e.key === 'ArrowLeft') setLightbox((i) => (i === null ? i : (i - 1 + count) % count));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [lightbox, listing]);

  const seoCategory = listing ? getCategory(listing.category) : undefined;
  const seoPrice = listing
    ? getDisplayPrice(listing, { isMod: seller?.is_mod ?? false, globalBp: feeBp, feeCapVnd }).display
    : null;
  const seoImage = listing?.images[0]?.url
    ? cldUrl(listing.images[0].url, { width: 1200, height: 630, crop: 'fill' })
    : undefined;
  const seoDescription = listing
    ? `${listing.title}${seoPrice !== null ? ` — ${formatVND(seoPrice)}` : ''} · ${getConditionLabel(listing.condition)}${listing.province ? ` · ${listing.province}` : ''}. ${listing.description.replace(/\s+/g, ' ').slice(0, 110)}`
    : undefined;
  const seoJsonLd = listing && ['active', 'sold'].includes(listing.status)
    ? {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'Product',
            name: listing.title,
            description: listing.description.slice(0, 500),
            image: listing.images.map((img) => cldUrl(img.url, { width: 1200 })),
            ...(listing.brand ? { brand: { '@type': 'Brand', name: listing.brand } } : {}),
            category: seoCategory?.label ?? listing.category,
            itemCondition:
              listing.condition === 'for_parts'
                ? 'https://schema.org/DamagedCondition'
                : 'https://schema.org/UsedCondition',
            offers: {
              '@type': 'Offer',
              url: `${SITE_URL}/listing/${listing.id}`,
              priceCurrency: 'VND',
              price: seoPrice ?? listing.price,
              availability:
                listing.status === 'active'
                  ? 'https://schema.org/InStock'
                  : 'https://schema.org/OutOfStock',
              itemCondition:
                listing.condition === 'for_parts'
                  ? 'https://schema.org/DamagedCondition'
                  : 'https://schema.org/UsedCondition',
              ...(seller
                ? {
                    seller: {
                      '@type': 'Person',
                      name: seller.display_name,
                      url: `${SITE_URL}/u/${listing.seller_id}`,
                    },
                  }
                : {}),
            },
          },
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Trang chủ', item: `${SITE_URL}/` },
              {
                '@type': 'ListItem',
                position: 2,
                name: seoCategory?.label ?? listing.category,
                item: `${SITE_URL}/?category=${encodeURIComponent(listing.category)}`,
              },
              {
                '@type': 'ListItem',
                position: 3,
                name: listing.title,
                item: `${SITE_URL}/listing/${listing.id}`,
              },
            ],
          },
        ],
      }
    : null;

  useDocumentTitle(
    listing
      ? `${listing.title}${seoPrice !== null ? ` — ${formatVND(seoPrice)}` : ''}`
      : !loading
        ? 'Không tìm thấy sản phẩm'
        : null,
    {
      description: seoDescription,
      canonicalPath: listing ? `/listing/${listing.id}` : id ? `/listing/${id}` : '/',
      image: seoImage,
      ogType: listing ? 'product' : 'website',
      noindex: !loading && (!listing || !['active', 'sold'].includes(listing.status)),
      jsonLd: seoJsonLd,
    },
  );

  if (loading) return <ListingDetailSkeleton />;
  if (error) return <div className="mx-auto max-w-2xl"><Alert kind="error">{error}</Alert></div>;
  if (!listing) {
    return (
      <div className="card mx-auto mt-8 max-w-md p-8 text-center">
        <h1 className="text-lg font-semibold">Không tìm thấy sản phẩm</h1>
        <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">Tin đăng không tồn tại, đã bán hoặc đang bị ẩn.</p>
        <Link to="/" className="btn-primary mt-4">Về trang chủ</Link>
      </div>
    );
  }

  const isOwner = user?.id === listing.seller_id;
  const images = listing.images;
  const canBuy = listing.status === 'active' && listing.ship_cod && !isOwner;
  const category = getCategory(listing.category);
  const sellerIsMod = seller?.is_mod ?? false;
  const fees = calcFees(listing.price, listing.fee_payer, sellerIsMod, feeBp, feeCapVnd);
  const dp = getDisplayPrice(listing, { isMod: sellerIsMod, globalBp: feeBp, feeCapVnd });

  const specs: { label: string; value: string }[] = [
    { label: 'Phân loại', value: category?.label ?? listing.category },
    ...(listing.brand ? [{ label: 'Thương hiệu', value: listing.brand }] : []),
    { label: 'Tình trạng', value: getConditionLabel(listing.condition) },
    { label: 'Hộp & phụ kiện', value: getBoxStatusLabel(listing.box_status) },
    { label: 'Gặp trực tiếp', value: listing.province ?? 'Không (chỉ gửi hàng)' },
    { label: 'Gửi hàng', value: listing.ship_cod ? 'Có — người mua trả phí giao hàng' : 'Không' },
    { label: 'Ngày đăng', value: new Date(listing.created_at).toLocaleDateString('vi-VN') },
  ];

  const shareUrl = `${window.location.origin}/listing/${listing.id}`;
  const safeVerificationUrl = safeCloudinaryUrl(listing.verification_image_url);
  const safeFacebookUrl = safeHttpUrl(facebook);

  const handleCopyShare = async (mode: 'link' | 'snippet') => {
    const content =
      mode === 'link'
        ? shareUrl
        : [
            `[VAHA Market · 0% phí] ${listing.title}`,
            `Giá: ${formatVND(dp.display)} · ${getConditionLabel(listing.condition)}${listing.province ? ` · ${listing.province}` : ''}`,
            `Giao dịch bảo lãnh trung gian: ${shareUrl}`,
          ].join('\n');
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMode(mode);
      setTimeout(() => setCopiedMode((cur) => (cur === mode ? null : cur)), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className={`mx-auto max-w-6xl space-y-6 ${canBuy ? 'pb-20 lg:pb-0' : ''}`}>
      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-xs text-[#6E6E73] dark:text-[#86868B]">
        <Link to="/" className="shrink-0 transition-colors hover:text-[#1D1D1F] hover:underline dark:hover:text-[#F5F5F7]">
          Trang chủ
        </Link>
        <ChevronRight size={13} strokeWidth={1.75} className="shrink-0 text-[#86868B]" />
        <Link
          to={`/?category=${encodeURIComponent(listing.category)}`}
          className="shrink-0 transition-colors hover:text-[#1D1D1F] hover:underline dark:hover:text-[#F5F5F7]"
        >
          {category?.label ?? listing.category}
        </Link>
        <ChevronRight size={13} strokeWidth={1.75} className="shrink-0 text-[#86868B]" />
        <span className="min-w-0 truncate font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{listing.title}</span>
      </nav>

      {/* Bố cục 2 cột rộng thoáng */}
      <div className="grid w-full min-w-0 items-start gap-8 lg:grid-cols-[1.35fr_1fr]">
        {/* CỘT TRÁI: Gallery lớn + Thông số & Mô tả */}
        <div className="min-w-0 w-full space-y-6">
          <div className="card w-full min-w-0 overflow-hidden rounded-3xl p-3 sm:p-4">
            {/* Segmented Control chuyển đổi Ảnh sản phẩm / Ảnh xác thực */}
            {listing.verification_image_url && (
              <div className="mb-3 inline-flex w-full rounded-full bg-black/[0.05] p-1 text-xs font-medium dark:bg-white/[0.08] sm:text-sm">
                <button
                  type="button"
                  onClick={() => setGalleryTab('product')}
                  className={`flex-1 whitespace-nowrap rounded-full px-3 py-2 text-center transition-colors ${
                    galleryTab === 'product'
                      ? 'bg-white text-[#1D1D1F] dark:bg-[#2A2A2D] dark:text-[#F5F5F7]'
                      : 'text-[#6E6E73] hover:text-[#1D1D1F] dark:text-[#86868B] dark:hover:text-[#F5F5F7]'
                  }`}
                >
                  Ảnh sản phẩm ({images.length})
                </button>
                <button
                  type="button"
                  onClick={() => setGalleryTab('verification')}
                  className={`flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 py-2 text-center transition-colors ${
                    galleryTab === 'verification'
                      ? 'bg-white text-[#1D1D1F] dark:bg-[#2A2A2D] dark:text-[#F5F5F7]'
                      : 'text-[#6E6E73] hover:text-[#1D1D1F] dark:text-[#86868B] dark:hover:text-[#F5F5F7]'
                  }`}
                >
                  <BadgeCheck size={14} strokeWidth={1.75} className="shrink-0 text-[#0071E3] dark:text-[#2997FF]" />
                  <span className="sm:hidden">Ảnh xác thực</span>
                  <span className="hidden sm:inline">Ảnh xác thực chính chủ</span>
                </button>
              </div>
            )}

            {galleryTab === 'product' ? (
              <div className="min-w-0">
                <button
                  type="button"
                  onClick={() => setLightbox(active)}
                  className="block aspect-[4/3] w-full overflow-hidden rounded-2xl bg-white p-3 dark:bg-[#000000]"
                  aria-label="Phóng to ảnh"
                >
                  <img
                    src={cldUrl(images[active]?.url ?? '', { width: 1200 })}
                    alt={listing.title}
                    className="h-full w-full object-contain"
                  />
                </button>
                {images.length > 1 && (
                  <div className="mt-3 max-w-full overflow-x-auto pb-1">
                    <ul className="flex w-max gap-2.5">
                      {images.map((img, i) => (
                        <li key={`${img.url}-${i}`} className="shrink-0">
                          <button
                            type="button"
                            onClick={() => setActive(i)}
                            aria-label={`Xem ảnh ${i + 1}`}
                            className={`h-14 w-14 shrink-0 overflow-hidden rounded-xl border transition-opacity sm:h-16 sm:w-16 ${
                              i === active
                                ? 'border-[#0071E3] ring-2 ring-[#0071E3] dark:border-[#2997FF] dark:ring-[#2997FF]'
                                : 'border-black/[0.08] opacity-70 hover:opacity-100 dark:border-white/[0.10]'
                            }`}
                          >
                            <img src={cldUrl(img.url, { width: 160, height: 160, crop: 'fill' })} alt="" className="h-full w-full object-cover" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {safeVerificationUrl && (
                  <a
                    href={safeVerificationUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block aspect-[4/3] w-full overflow-hidden rounded-2xl bg-white p-3 dark:bg-[#000000]"
                  >
                    <img
                      src={cldUrl(safeVerificationUrl, { width: 1200 })}
                      alt="Ảnh xác thực viết tay chính chủ"
                      className="h-full w-full object-contain"
                    />
                  </a>
                )}
                <p className="text-xs leading-relaxed text-[#6E6E73] dark:text-[#86868B]">
                  Ảnh sản phẩm kèm giấy viết tay ghi &ldquo;VAHA + ngày + tên Facebook&rdquo; đã được duyệt.
                </p>
              </div>
            )}
          </div>

          {/* Thông số & Mô tả */}
          <section className="card min-w-0 w-full divide-y divide-black/[0.06] rounded-3xl dark:divide-white/[0.08]">
            <div className="min-w-0 w-full p-5 sm:p-6">
              <h2 className="text-base font-semibold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                Thông số &amp; Tình trạng
              </h2>
              <dl className="mt-3.5 min-w-0 w-full divide-y divide-black/[0.05] text-sm dark:divide-white/[0.06]">
                {specs.map((s) => (
                  <div key={s.label} className="flex items-start justify-between gap-3 py-2.5">
                    <dt className="shrink-0 text-[#6E6E73] dark:text-[#86868B]">{s.label}</dt>
                    <dd className="min-w-0 break-words text-right font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{s.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="min-w-0 w-full p-5 sm:p-6">
              <h2 className="text-base font-semibold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                Mô tả chi tiết
              </h2>
              <p className="mt-3 break-words whitespace-pre-line text-sm leading-relaxed text-[#1D1D1F]/90 dark:text-[#F5F5F7]/90">
                {listing.description}
              </p>
            </div>
          </section>
        </div>

        {/* CỘT PHẢI: Sticky Purchase Panel */}
        <aside className="min-w-0 w-full space-y-5 lg:sticky lg:top-20">
          <div className="card space-y-5 rounded-3xl p-5 sm:p-6">
            <div>
              <h1 className="text-xl font-semibold leading-tight tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7] sm:text-2xl">
                {listing.title}
              </h1>
              <div className="mt-3">
                <PriceTag
                  size="lg"
                  display={dp.display}
                  strike={dp.strike}
                  percent={dp.percent}
                  feePromo={dp.feePromo}
                  note={fees.buyerFee > 0 ? 'Giá trọn gói đã bao gồm phí trung gian' : undefined}
                />
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-xs text-[#6E6E73] dark:text-[#86868B]">
                {listing.province && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin size={13} strokeWidth={1.75} /> {listing.province}
                  </span>
                )}
                {listing.ship_cod && (
                  <span className="inline-flex items-center gap-1">
                    <Truck size={13} strokeWidth={1.75} /> Gửi hàng toàn quốc
                  </span>
                )}
                {listing.verification_image_url && (
                  <span className="inline-flex items-center gap-1 font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                    <BadgeCheck size={13} strokeWidth={1.75} className="text-[#0071E3] dark:text-[#2997FF]" /> Ảnh xác thực
                  </span>
                )}
              </div>
            </div>

            {canBuy && (
              <PriceBreakdown
                listPrice={fees.listPrice}
                buyerFee={fees.buyerFee}
                total={fees.buyerPays}
                feePayer={listing.fee_payer}
                feeRateBp={fees.feeRateBp}
                waivedReason={sellerIsMod ? 'Mod' : undefined}
                isFeeCapped={fees.isFeeCapped}
                feeCapVnd={fees.feeCapVnd}
                feeSavedAmount={fees.feeSavedAmount}
              />
            )}

            {/* Hành động mua */}
            {listing.status !== 'active' ? (
              <Alert kind="info">
                {isOwner ? STATUS_TEXT[listing.status] ?? `Trạng thái: ${listing.status}.` : 'Sản phẩm không còn mở bán.'}
              </Alert>
            ) : isOwner ? (
              <div className="space-y-2.5">
                <Alert kind="info">Đây là tin của bạn.</Alert>
                <Link to={`/sell/${listing.id}/edit`} className="btn-secondary w-full">
                  Sửa tin
                </Link>
              </div>
            ) : !listing.ship_cod ? (
              <div className="space-y-2.5">
                <Alert kind="info">
                  Tin chỉ gặp trực tiếp{listing.province ? ` tại ${listing.province}` : ''}. Xem Facebook hoặc nhắn người bán bên dưới.
                </Alert>
                <button
                  type="button"
                  disabled={chatBusy !== null}
                  onClick={async () => {
                    if (!user) {
                      void signIn();
                      return;
                    }
                    setChatBusy('chat');
                    setChatError(null);
                    try {
                      const cid = await startOrGetConversation(listing.id);
                      navigate(`/messages/${cid}`);
                    } catch (err) {
                      setChatError(getErrorMessage(err));
                      setChatBusy(null);
                    }
                  }}
                  className="btn-secondary w-full py-2.5 text-xs font-medium"
                >
                  {chatBusy === 'chat' ? <Loader2 size={14} className="animate-spin" /> : <MessageSquare size={14} />}
                  {user ? 'Nhắn người bán' : 'Đăng nhập để nhắn tin'}
                </button>
                {chatError && <Alert kind="error">{chatError}</Alert>}
              </div>
            ) : (
              <div className="space-y-2.5">
                {acceptedOffer && (
                  <div className="space-y-2.5 rounded-2xl border border-[#0071E3]/20 bg-[#0071E3]/[0.06] p-3.5 text-xs dark:border-[#2997FF]/25 dark:bg-[#2997FF]/10">
                    <div className="flex items-center justify-between gap-2 text-[#1D1D1F] dark:text-[#F5F5F7]">
                      <span className="flex items-center gap-1.5 font-semibold">
                        <Tag size={13} className="text-[#0071E3] dark:text-[#2997FF]" /> Giá đã chốt riêng với bạn
                      </span>
                      <strong className="text-sm tabular-nums">{formatVND(acceptedOffer.offered_price)}</strong>
                    </div>
                    <button
                      type="button"
                      className="btn-primary w-full py-2.5 text-xs font-medium"
                      onClick={() => {
                        setUseAcceptedOfferInBuy(true);
                        setBuyOpen(true);
                      }}
                    >
                      <ShieldCheck size={15} strokeWidth={1.75} />
                      Đặt mua với giá đã chốt ({formatVND(acceptedOffer.offered_price)})
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  className={acceptedOffer ? 'btn-secondary w-full py-2.5 text-xs font-medium' : 'btn-primary w-full py-3 text-sm font-medium'}
                  onClick={() => {
                    if (!user) {
                      void signIn();
                      return;
                    }
                    setUseAcceptedOfferInBuy(false);
                    setBuyOpen(true);
                  }}
                >
                  <ShieldCheck size={17} strokeWidth={1.75} />
                  {user
                    ? acceptedOffer
                      ? `Đặt mua giá niêm yết (${formatVND(listing.price)})`
                      : 'Đặt mua qua trung gian'
                    : 'Đăng nhập để đặt mua'}
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={chatBusy !== null}
                    onClick={async () => {
                      if (!user) {
                        void signIn();
                        return;
                      }
                      setChatBusy('chat');
                      setChatError(null);
                      try {
                        const cid = await startOrGetConversation(listing.id);
                        navigate(`/messages/${cid}`);
                      } catch (err) {
                        setChatError(getErrorMessage(err));
                        setChatBusy(null);
                      }
                    }}
                    className="btn-secondary h-9 px-3 text-xs"
                  >
                    {chatBusy === 'chat' ? <Loader2 size={14} className="animate-spin" /> : <MessageSquare size={14} />}
                    Nhắn người bán
                  </button>
                  <button
                    type="button"
                    disabled={chatBusy !== null}
                    onClick={async () => {
                      if (!user) {
                        void signIn();
                        return;
                      }
                      setChatBusy('offer');
                      setChatError(null);
                      try {
                        const cid = await startOrGetConversation(listing.id);
                        navigate(`/messages/${cid}?offer=1`);
                      } catch (err) {
                        setChatError(getErrorMessage(err));
                        setChatBusy(null);
                      }
                    }}
                    className="btn-secondary h-9 px-3 text-xs"
                  >
                    {chatBusy === 'offer' ? <Loader2 size={14} className="animate-spin" /> : <Tag size={14} />}
                    Trả giá
                  </button>
                </div>

                {chatError && <Alert kind="error">{chatError}</Alert>}

                <p className="pt-0.5 text-center text-xs text-[#6E6E73] dark:text-[#86868B]">
                  Đặt mua đồng nghĩa đồng ý với{' '}
                  <Link to="/terms" className="font-medium text-[#0071E3] hover:underline dark:text-[#2997FF]">
                    Điều khoản sử dụng
                  </Link>
                  .
                </p>
              </div>
            )}

            {canBuy && <BuyerProtectionSteps layout="compact" />}
          </div>

          {/* Thông tin người bán */}
          {seller && (
            <div className="card space-y-3.5 rounded-3xl p-5">
              <div className="flex items-center gap-3">
                <Link to={`/u/${listing.seller_id}`} className="shrink-0">
                  <Avatar name={seller.display_name} url={seller.avatar_url} size={42} />
                </Link>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                    <Link to={`/u/${listing.seller_id}`} className="truncate hover:underline">
                      {seller.display_name}
                    </Link>
                    {seller.is_mod && <ModBadge />}
                  </p>
                  <p className="text-xs tabular-nums text-[#6E6E73] dark:text-[#86868B]">
                    Đã bán <strong className="text-[#1D1D1F] dark:text-[#F5F5F7]">{seller.sold_count}</strong> đơn · Đã đối chiếu FB &amp; NH
                  </p>
                  <div className="mt-0.5">
                    <Link
                      to={`/u/${listing.seller_id}?tab=reviews`}
                      className="inline-flex items-center hover:underline"
                    >
                      <RatingSummaryBadge
                        avg={seller.seller_rating_avg}
                        count={seller.seller_rating_count}
                      />
                    </Link>
                  </div>
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Link to={`/u/${listing.seller_id}`} className="btn-secondary w-full text-xs">
                  <Store size={13} strokeWidth={1.75} /> Xem gian hàng
                </Link>
                {safeFacebookUrl ? (
                  <a
                    href={safeFacebookUrl}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="btn-secondary w-full text-xs"
                  >
                    Facebook <ExternalLink size={13} strokeWidth={1.75} />
                  </a>
                ) : (
                  <span className="flex items-center justify-center rounded-full border border-black/[0.06] px-3 py-1.5 text-xs text-[#86868B] dark:border-white/[0.08]">
                    Chưa có Facebook
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Chia sẻ, lưu tin & báo cáo */}
          <div className="card space-y-2.5 rounded-3xl p-5">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              <Share2 size={14} strokeWidth={1.75} className="text-[#0071E3] dark:text-[#2997FF]" />
              Chia sẻ &amp; Tương tác
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleCopyShare('link')}
                className="btn-secondary h-9 px-3 text-xs"
              >
                {copiedMode === 'link' ? <Check size={14} strokeWidth={2} className="text-[#0071E3] dark:text-[#2997FF]" /> : <Copy size={14} strokeWidth={1.75} />}
                {copiedMode === 'link' ? 'Đã chép' : 'Chép liên kết'}
              </button>
              <button
                type="button"
                onClick={() => void handleCopyShare('snippet')}
                className="btn-secondary h-9 px-3 text-xs"
              >
                {copiedMode === 'snippet' ? <Check size={14} strokeWidth={2} className="text-[#0071E3] dark:text-[#2997FF]" /> : <Share2 size={14} strokeWidth={1.75} />}
                {copiedMode === 'snippet' ? 'Đã chép' : 'Mẫu chia sẻ'}
              </button>
              {listing.status === 'active' && (
                <button
                  type="button"
                  onClick={() => void toggleSave(listing.id)}
                  className={`h-9 px-3 text-xs ${
                    isSaved(listing.id)
                      ? 'btn border border-[#0071E3]/30 bg-[#0071E3]/10 text-[#0071E3] hover:bg-[#0071E3]/15 dark:border-[#2997FF]/35 dark:bg-[#2997FF]/15 dark:text-[#2997FF]'
                      : 'btn-secondary'
                  }`}
                >
                  <Bookmark size={14} strokeWidth={1.75} className={isSaved(listing.id) ? 'fill-current' : ''} />
                  {isSaved(listing.id) ? 'Đã lưu tin' : 'Lưu tin'}
                </button>
              )}
              {listing.status === 'active' && !isOwner && (
                <button
                  type="button"
                  onClick={() => (user ? setReportOpen(true) : void signIn())}
                  className="btn-secondary h-9 px-3 text-xs text-red-600 dark:text-red-400"
                >
                  <Flag size={13} strokeWidth={1.75} /> Báo cáo tin
                </button>
              )}
            </div>
          </div>

          {/* Công cụ quản trị nhanh dành cho Admin */}
          {isAdmin && (
            <div className="card space-y-2.5 rounded-3xl border-[#0071E3]/20 p-5 dark:border-[#2997FF]/25">
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                  <ShieldCheck size={14} strokeWidth={1.75} className="text-[#0071E3] dark:text-[#2997FF]" />
                  Quản trị tin đăng
                </p>
                <Link to="/admin?tab=listings" className="text-xs font-medium text-[#0071E3] hover:underline dark:text-[#2997FF]">
                  Mở quản trị
                </Link>
              </div>
              {adminNotice && <Alert kind="success">{adminNotice}</Alert>}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setInspectSellerId(listing.seller_id)}
                  className="btn-secondary h-8 px-2.5 text-xs"
                >
                  <Eye size={13} strokeWidth={1.75} /> Hồ sơ người bán
                </button>
                {listing.status !== 'reserved' && listing.status !== 'sold' && listing.status !== 'removed' && (
                  <button
                    type="button"
                    onClick={() => setAdminModMode('remove')}
                    className="btn-secondary h-8 px-2.5 text-xs text-amber-700 dark:text-amber-300"
                  >
                    <Ban size={13} strokeWidth={1.75} /> Gỡ tin
                  </button>
                )}
                {listing.status !== 'reserved' && listing.status !== 'sold' && (
                  <button
                    type="button"
                    onClick={() => setAdminModMode('delete')}
                    className="btn-ghost col-span-2 h-8 border border-red-500/25 px-2.5 text-xs text-red-600 hover:bg-red-500/10 dark:border-red-400/25 dark:text-red-400"
                  >
                    <Trash2 size={13} strokeWidth={1.75} /> Xóa vĩnh viễn tin này
                  </button>
                )}
              </div>
            </div>
          )}

          <p className="px-1 text-xs leading-relaxed text-[#6E6E73] dark:text-[#86868B]">
            Quay video mở hộp đủ 6 mặt khi nhận hàng. Chỉ chuyển khoản qua mã QR trên đơn.
          </p>
        </aside>
      </div>

      {/* Sản phẩm cùng phân loại (giữ chân người xem từ link chia sẻ) */}
      {related.length > 0 && (
        <section className="space-y-4 pt-4" aria-label="Sản phẩm cùng phân loại">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7]">
              Sản phẩm cùng phân loại
            </h2>
            <Link
              to={`/?category=${encodeURIComponent(listing.category)}`}
              className="text-xs font-medium text-[#0071E3] hover:underline dark:text-[#2997FF]"
            >
              Xem thêm →
            </Link>
          </div>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-4 sm:gap-6">
            {related.map((item) => (
              <li key={item.id} className="min-w-0">
                <Link
                  to={`/listing/${item.id}`}
                  className="card group flex h-full flex-col overflow-hidden transition-colors duration-300 hover:border-black/[0.14] dark:hover:border-white/[0.18]"
                >
                  <div className="aspect-[4/3] w-full overflow-hidden bg-white dark:bg-[#0A0A0C]">
                    {item.images[0] && (
                      <img
                        src={cldUrl(item.images[0].url, { width: 420, height: 315, crop: 'fill' })}
                        alt={item.title}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                      />
                    )}
                  </div>
                  <div className="flex flex-1 flex-col p-3.5">
                    <p className="line-clamp-2 min-h-[2.25rem] text-xs font-semibold leading-snug tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] sm:text-sm">
                      {item.title}
                    </p>
                    <p className="mt-1.5 text-sm font-semibold tracking-[-0.02em] tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {formatVND(item.price)}
                    </p>
                    <p className="mt-auto truncate pt-2 text-[11px] text-[#6E6E73] dark:text-[#86868B]">
                      {item.province ?? 'Toàn quốc'}
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Lightbox */}
      {lightbox !== null && images.length > 0 && images[lightbox] && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xem ảnh"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-xl"
          onClick={() => setLightbox(null)}
        >
          <button
            type="button"
            className="absolute right-4 top-4 rounded-full bg-white/15 p-2.5 text-white backdrop-blur-md transition-colors hover:bg-white/25"
            onClick={() => setLightbox(null)}
            aria-label="Đóng"
          >
            <X size={20} strokeWidth={1.75} />
          </button>
          {images.length > 1 && (
            <>
              <button
                type="button"
                className="absolute left-3 rounded-full bg-white/15 p-2.5 text-white backdrop-blur-md transition-colors hover:bg-white/25"
                aria-label="Ảnh trước"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightbox((lightbox - 1 + images.length) % images.length);
                }}
              >
                <ChevronLeft size={24} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className="absolute right-3 rounded-full bg-white/15 p-2.5 text-white backdrop-blur-md transition-colors hover:bg-white/25"
                aria-label="Ảnh sau"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightbox((lightbox + 1) % images.length);
                }}
              >
                <ChevronRight size={24} strokeWidth={1.75} />
              </button>
            </>
          )}
          <img
            src={cldUrl(images[lightbox].url, { width: 1800 })}
            alt=""
            className="max-h-[90vh] max-w-[92vw] object-contain"
            onClick={(e) => e.stopPropagation()}
          />
          <span className="absolute bottom-5 rounded-full bg-white/15 px-3 py-1 text-xs font-medium tabular-nums text-white backdrop-blur-md">
            {lightbox + 1} / {images.length}
          </span>
        </div>
      )}

      {/* Thanh đặt mua cố định dưới cùng cho Mobile (Thumb-zone) */}
      {canBuy && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-black/[0.06] bg-[#FBFBFD]/85 px-4 py-2.5 backdrop-blur-xl dark:border-white/[0.08] dark:bg-[#000000]/80 lg:hidden">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
            <div className="min-w-0 tabular-nums">
              <p className="text-[11px] text-[#6E6E73] dark:text-[#86868B]">
                {acceptedOffer ? 'Giá đã chốt riêng' : 'Tổng thanh toán'}
              </p>
              <p className="truncate text-base font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                {formatVND(
                  acceptedOffer
                    ? calcFees(acceptedOffer.offered_price, listing.fee_payer, sellerIsMod, feeBp, feeCapVnd).buyerPays
                    : fees.buyerPays,
                )}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                disabled={chatBusy !== null}
                aria-label="Nhắn người bán"
                onClick={async () => {
                  if (!user) {
                    void signIn();
                    return;
                  }
                  setChatBusy('chat');
                  setChatError(null);
                  try {
                    const cid = await startOrGetConversation(listing.id);
                    navigate(`/messages/${cid}`);
                  } catch (err) {
                    setChatError(getErrorMessage(err));
                    setChatBusy(null);
                  }
                }}
                className="btn-secondary h-10 px-3 text-xs"
              >
                {chatBusy === 'chat' ? <Loader2 size={15} className="animate-spin" /> : <MessageSquare size={15} />}
                Nhắn
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!user) {
                    void signIn();
                    return;
                  }
                  setUseAcceptedOfferInBuy(Boolean(acceptedOffer));
                  setBuyOpen(true);
                }}
                className="btn-primary shrink-0 px-4 py-2.5 text-xs font-semibold sm:text-sm"
              >
                <ShieldCheck size={16} strokeWidth={1.75} />
                {user ? (acceptedOffer ? 'Mua giá chốt' : 'Đặt mua') : 'Đăng nhập để mua'}
              </button>
            </div>
          </div>
        </div>
      )}

      {buyOpen && (
        <BuyDialog
          listing={listing}
          sellerIsMod={sellerIsMod}
          acceptedOffer={useAcceptedOfferInBuy ? acceptedOffer : null}
          onClose={() => {
            setBuyOpen(false);
            setUseAcceptedOfferInBuy(false);
          }}
        />
      )}

      {reportOpen && (
        <ReportListingModal
          listingId={listing.id}
          listingTitle={listing.title}
          onClose={() => setReportOpen(false)}
        />
      )}

      {isAdmin && adminModMode && (
        <Suspense fallback={null}>
          <ListingModerationModal
            mode={adminModMode}
            listing={listing}
            sellerName={seller?.display_name}
            sellerIsBanned={seller?.is_banned}
            sellerWarningCount={seller?.warning_count}
            onClose={() => setAdminModMode(null)}
            onDone={(res) => {
              const wasDelete = adminModMode === 'delete';
              setAdminModMode(null);
              if (wasDelete) {
                navigate('/admin?tab=listings');
                return;
              }
              if (res.listing) setListing(res.listing);
              setAdminNotice('Đã gỡ tin đăng khỏi sàn.');
            }}
          />
        </Suspense>
      )}

      {isAdmin && inspectSellerId && (
        <Suspense fallback={null}>
          <MemberDetailModal
            userId={inspectSellerId}
            onClose={() => setInspectSellerId(null)}
            onSelectUser={(uid) => setInspectSellerId(uid)}
          />
        </Suspense>
      )}

      <AcceptedOfferLoader
        userId={user?.id ?? null}
        listingId={listing.id}
        sellerId={listing.seller_id}
        status={listing.status}
        onLoaded={setAcceptedOffer}
      />
    </div>
  );
}

function AcceptedOfferLoader({
  userId,
  listingId,
  sellerId,
  status,
  onLoaded,
}: {
  userId: string | null;
  listingId: string;
  sellerId: string;
  status: Listing['status'];
  onLoaded: (offer: PriceOffer | null) => void;
}) {
  useEffect(() => {
    if (!userId || userId === sellerId || status !== 'active') {
      onLoaded(null);
      return;
    }
    let alive = true;
    getListingAcceptedOffer(listingId).then((offer) => {
      if (alive) onLoaded(offer);
    });
    return () => {
      alive = false;
    };
  }, [userId, listingId, sellerId, status, onLoaded]);

  return null;
}
