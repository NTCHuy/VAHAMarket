import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, ArrowRight, Camera, CheckCircle2, ImagePlus, Landmark, Loader2, RefreshCw, Truck, X, XCircle } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { cldUrl, uploadImage, validateImage } from '@/lib/cloudinary';
import { calcFees, formatVND } from '@/lib/money';
import { getErrorMessage } from '@/lib/errors';
import { validateListingContent } from '@/lib/moderation';
import { isUuid } from '@/lib/url';
import { BOX_STATUS_OPTIONS, CATEGORIES, LISTING_CONDITIONS, type BoxStatus, type ListingCondition } from '@/constants/categories';
import { type FeePayer } from '@/constants/fees';
import { PROVINCES } from '@/constants/provinces';
import { Alert, Field, PageLoader } from '@/components/ui';
import NotificationHint from '@/components/NotificationHint';
import SellerTermsModal, { hasAcceptedSellerTerms } from '@/components/SellerTermsModal';
import { usePlatformSettings } from '@/context/PlatformSettingsContext';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import type { BankAccount, Listing, ListingStatus } from '@/types';

const MAX_IMAGES = 6;
const MIN_PRICE = 10_000;
const MAX_PRICE = 1_000_000_000;

/** Route /sell và /sell/:id/edit dùng chung form; `key` đảm bảo form được dựng lại khi đổi tin. */
export default function CreateListingPage() {
  const { id } = useParams<{ id: string }>();
  return <ListingForm key={id ?? 'new'} listingId={id} />;
}

interface ImageItem {
  key: string;
  url: string | null;
  publicId?: string;
  width?: number;
  height?: number;
  preview: string;
  progress: number;
  state: 'uploading' | 'done' | 'error';
  error?: string;
  file?: File;
  isObjectUrl: boolean;
}

interface VerificationItem {
  url: string | null;
  preview: string;
  progress: number;
  state: 'uploading' | 'done' | 'error';
  error?: string;
  isObjectUrl: boolean;
}

type EditableStatus = Extract<ListingStatus, 'draft' | 'active' | 'hidden'>;

const STATUS_LABEL: Record<EditableStatus, string> = {
  active: 'Đang bán (hiển thị công khai)',
  draft: 'Nháp (chỉ mình tôi thấy)',
  hidden: 'Tạm ẩn',
};

let keySeq = 0;
const nextKey = () => `img-${Date.now()}-${keySeq++}`;

function ListingForm({ listingId }: { listingId?: string }) {
  const { user, profile, contact, isAdmin } = useAuth();
  const { feeBp, feeCapVnd } = usePlatformSettings();
  const navigate = useNavigate();
  const isEdit = Boolean(listingId);
  useDocumentTitle(isEdit ? 'Sửa tin đăng' : 'Đăng bán sản phẩm', { noindex: true });
  const [termsAccepted, setTermsAccepted] = useState<boolean>(() => isEdit || hasAcceptedSellerTerms());

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [locked, setLocked] = useState<ListingStatus | null>(null);
  const [accounts, setAccounts] = useState<BankAccount[]>([]);

  const [images, setImages] = useState<ImageItem[]>([]);
  const [imageNotice, setImageNotice] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [brand, setBrand] = useState('');
  const [category, setCategory] = useState('');
  const [condition, setCondition] = useState<ListingCondition | ''>('');
  const [boxStatus, setBoxStatus] = useState<BoxStatus>('full');
  const [priceText, setPriceText] = useState('');
  const [hadAdminDiscount, setHadAdminDiscount] = useState(false); // tin đang có giá ưu đãi do Admin đặt
  const [feePayer, setFeePayer] = useState<FeePayer>('SELLER');
  const [province, setProvince] = useState('');
  const [shipCod, setShipCod] = useState(true);
  const [description, setDescription] = useState('');
  const [bankAccountId, setBankAccountId] = useState('');
  const [status, setStatus] = useState<EditableStatus>('active');
  const [listingStatus, setListingStatus] = useState<ListingStatus | null>(null); // trạng thái hiện tại khi sửa tin
  const [rejectionReason, setRejectionReason] = useState<string | null>(null);
  const [verification, setVerification] = useState<VerificationItem | null>(null);
  const [verificationNotice, setVerificationNotice] = useState<string | null>(null);

  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState<'publish' | 'draft' | 'save' | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const imagesRef = useRef<ImageItem[]>([]);
  imagesRef.current = images;
  const verificationRef = useRef<VerificationItem | null>(null);
  verificationRef.current = verification;
  const verificationReqIdRef = useRef(0);
  const saveLockRef = useRef(false);

  // Giải phóng object URL khi rời trang
  useEffect(
    () => () => {
      imagesRef.current.forEach((i) => i.isObjectUrl && URL.revokeObjectURL(i.preview));
      if (verificationRef.current?.isObjectUrl) URL.revokeObjectURL(verificationRef.current.preview);
    },
    [],
  );

  // Tải tài khoản ngân hàng (+ tin cần sửa)
  useEffect(() => {
    if (!user) return;
    let active = true;
    (async () => {
      try {
        const bankRes = await supabase
          .from('bank_accounts')
          .select('*')
          .eq('user_id', user.id)
          .order('is_default', { ascending: false })
          .order('created_at', { ascending: true });
        if (bankRes.error) throw bankRes.error;
        const banks = (bankRes.data ?? []) as BankAccount[];
        if (!active) return;
        setAccounts(banks);

        if (listingId) {
          if (!isUuid(listingId)) throw new Error('Không tìm thấy tin đăng.');
          const res = await supabase.from('listings').select('*').eq('id', listingId).maybeSingle();
          if (res.error) throw res.error;
          const l = res.data as Listing | null;
          if (!l || l.seller_id !== user.id) throw new Error('Không tìm thấy tin đăng hoặc bạn không có quyền sửa.');
          if (!active) return;
          if (!['draft', 'pending_review', 'active', 'hidden', 'rejected'].includes(l.status)) {
            setLocked(l.status);
            return;
          }
          setTitle(l.title);
          setBrand(l.brand ?? '');
          setCategory(l.category);
          setCondition(l.condition);
          setBoxStatus(l.box_status);
          setPriceText(String(l.price));
          setHadAdminDiscount(l.original_price !== null);
          setFeePayer(l.fee_payer);
          setProvince(l.province ?? '');
          setShipCod(l.ship_cod);
          setDescription(l.description);
          setStatus(l.status === 'hidden' ? 'hidden' : 'active');
          setListingStatus(l.status);
          setRejectionReason(l.rejection_reason);
          if (l.verification_image_url) {
            setVerification({ url: l.verification_image_url, preview: cldUrl(l.verification_image_url, { width: 600 }), progress: 100, state: 'done', isObjectUrl: false });
          }
          setBankAccountId(l.bank_account_id ?? banks[0]?.id ?? '');
          setImages(
            l.images.map((img) => ({
              key: nextKey(),
              url: img.url,
              publicId: img.publicId,
              width: img.width,
              height: img.height,
              preview: cldUrl(img.url, { width: 400, height: 400, crop: 'fill' }),
              progress: 100,
              state: 'done',
              isObjectUrl: false,
            })),
          );
        } else {
          setBankAccountId(banks[0]?.id ?? ''); // đã sắp xếp: tài khoản mặc định đứng đầu
        }
      } catch (e) {
        if (active) setLoadError(getErrorMessage(e));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [user, listingId]);

  /* ----------------------------- Ảnh ----------------------------- */
  const patchImage = useCallback((key: string, patch: Partial<ImageItem>) => {
    setImages((prev) => prev.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  }, []);

  const startUpload = useCallback(
    async (key: string, file: File) => {
      patchImage(key, { state: 'uploading', progress: 0, error: undefined });
      try {
        const r = await uploadImage(file, {
          folder: 'listings',
          onProgress: (p) => patchImage(key, { progress: p }),
        });
        patchImage(key, { url: r.url, publicId: r.publicId, width: r.width, height: r.height, state: 'done', progress: 100 });
      } catch (e) {
        patchImage(key, { state: 'error', error: getErrorMessage(e) });
      }
    },
    [patchImage],
  );

  const onPickFiles = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ''; // cho phép chọn lại cùng 1 file
    if (files.length === 0) return;

    const room = MAX_IMAGES - images.length;
    const notices: string[] = [];
    if (files.length > room) notices.push(`Chỉ thêm được tối đa ${MAX_IMAGES} ảnh; đã bỏ qua ${files.length - room} ảnh.`);

    const accepted: ImageItem[] = [];
    for (const file of files.slice(0, Math.max(room, 0))) {
      const invalid = validateImage(file);
      if (invalid) {
        notices.push(`${file.name}: ${invalid}`);
        continue;
      }
      accepted.push({
        key: nextKey(),
        url: null,
        preview: URL.createObjectURL(file),
        progress: 0,
        state: 'uploading',
        file,
        isObjectUrl: true,
      });
    }
    setImageNotice(notices.length ? notices.join(' ') : null);
    if (accepted.length === 0) return;
    setImages((prev) => [...prev, ...accepted]);
    accepted.forEach((i) => void startUpload(i.key, i.file!));
  };

  const moveImage = (index: number, dir: -1 | 1) => {
    setImages((prev) => {
      const target = index + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return copy;
    });
  };

  const removeImage = (key: string) => {
    setImages((prev) => {
      const item = prev.find((i) => i.key === key);
      if (item?.isObjectUrl) URL.revokeObjectURL(item.preview);
      return prev.filter((i) => i.key !== key);
    });
  };

  /* ----------------------------- Ảnh xác thực chính chủ ----------------------------- */
  const onPickVerification = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const invalid = validateImage(file);
    if (invalid) {
      setVerificationNotice(invalid);
      return;
    }
    const reqId = ++verificationReqIdRef.current;
    setVerificationNotice(null);
    if (verificationRef.current?.isObjectUrl) URL.revokeObjectURL(verificationRef.current.preview);
    setVerification({ url: null, preview: URL.createObjectURL(file), progress: 0, state: 'uploading', isObjectUrl: true });
    try {
      const r = await uploadImage(file, {
        folder: 'verification',
        onProgress: (p) => {
          if (verificationReqIdRef.current === reqId) {
            setVerification((v) => (v ? { ...v, progress: p } : v));
          }
        },
      });
      if (verificationReqIdRef.current !== reqId) return;
      setVerification((v) => (v ? { ...v, url: r.url, state: 'done', progress: 100 } : v));
    } catch (err) {
      if (verificationReqIdRef.current !== reqId) return;
      setVerification((v) => (v ? { ...v, state: 'error', error: getErrorMessage(err) } : v));
    }
  };

  const removeVerification = () => {
    verificationReqIdRef.current += 1;
    if (verificationRef.current?.isObjectUrl) URL.revokeObjectURL(verificationRef.current.preview);
    setVerification(null);
  };

  /* ----------------------------- Giá & phí ----------------------------- */
  const price = priceText ? parseInt(priceText, 10) : 0;
  const priceValid = Number.isInteger(price) && price >= MIN_PRICE && price <= MAX_PRICE;
  const isMod = profile?.is_mod ?? false;
  const fees = useMemo(
    () => (priceValid ? calcFees(price, feePayer, isMod, feeBp, feeCapVnd) : null),
    [price, priceValid, feePayer, isMod, feeBp, feeCapVnd],
  );

  /* ----------------------------- Validate ----------------------------- */
  const uploading = images.some((i) => i.state === 'uploading');
  const uploadFailed = images.some((i) => i.state === 'error');

  // Bộ lọc dẫn dụ giao dịch ngoài sàn (cùng quy tắc với trigger trong DB)
  const contentErrors = useMemo(() => validateListingContent(title, description, brand), [title, description, brand]);

  const errors = useMemo(() => {
    const e: Record<string, string> = {};
    if (images.length === 0) e.images = 'Cần ít nhất 1 ảnh.';
    else if (uploading) e.images = 'Đang tải ảnh lên...';
    else if (uploadFailed) e.images = 'Có ảnh tải lỗi. Hãy thử lại hoặc xóa.';
    const t = title.trim();
    if (t.length < 5 || t.length > 120) e.title = 'Tiêu đề từ 5 đến 120 ký tự.';
    if (!category) e.category = 'Chọn phân loại.';
    if (!condition) e.condition = 'Chọn tình trạng.';
    if (!priceValid) e.price = `Giá bán từ ${formatVND(MIN_PRICE)} đến ${formatVND(MAX_PRICE)}.`;
    if (!province && !shipCod) e.delivery = 'Chọn gặp trực tiếp hoặc gửi hàng.';
    const d = description.trim();
    if (d.length < 10 || d.length > 5000) e.description = 'Mô tả từ 10 đến 5000 ký tự.';
    if (!bankAccountId) e.bank = 'Chọn tài khoản ngân hàng.';
    if (!verification) e.verification = 'Cần ảnh xác thực chính chủ.';
    else if (verification.state === 'uploading') e.verification = 'Đang tải ảnh xác thực...';
    else if (verification.state === 'error' || !verification.url) e.verification = 'Ảnh xác thực lỗi. Hãy chọn lại.';
    if (contentErrors.title) e.title = contentErrors.title;
    if (contentErrors.brand) e.brand = contentErrors.brand;
    if (contentErrors.description) e.description = contentErrors.description;
    return e;
  }, [verification, contentErrors, images.length, uploading, uploadFailed, title, category, condition, priceValid, province, shipCod, description, bankAccountId]);

  /* ----------------------------- Lưu ----------------------------- */
  // Mod/Admin được đăng thẳng; người thường gửi 'pending_review' (DB cũng ép như vậy)
  const canAutoApprove = isAdmin || (profile?.is_mod ?? false);
  const publishStatus: ListingStatus = canAutoApprove ? 'active' : 'pending_review';

  const save = async (targetStatus: ListingStatus, mode: 'publish' | 'draft' | 'save') => {
    if (saveLockRef.current) return;
    setSubmitted(true);
    setSaveError(null);
    if (Object.keys(errors).length > 0 || !condition) return;

    saveLockRef.current = true;
    setSaving(mode);
    try {
      const payload = {
        title: title.trim(),
        description: description.trim(),
        price,
        category,
        condition,
        brand: brand.trim() || null,
        province: province || null,
        box_status: boxStatus,
        ship_cod: shipCod,
        images: images.map((i) => ({ url: i.url, publicId: i.publicId, width: i.width, height: i.height })),
        bank_account_id: bankAccountId,
        fee_payer: feePayer,
        verification_image_url: verification?.url ?? '',
        status: targetStatus,
      };
      const res = listingId
        ? await supabase.from('listings').update(payload).eq('id', listingId).select('id').single()
        : await supabase.from('listings').insert(payload).select('id').single();
      if (res.error) throw res.error;
      navigate('/my-listings');
    } catch (e) {
      setSaveError(getErrorMessage(e));
    } finally {
      saveLockRef.current = false;
      setSaving(null);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!isEdit || listingStatus === 'draft') void save(publishStatus, 'publish');
    else if (listingStatus === 'active' || listingStatus === 'hidden') void save(status, 'save');
    else void save(publishStatus, 'save'); // đang chờ duyệt / bị từ chối → gửi duyệt lại
  };

  /* ----------------------------- Render ----------------------------- */
  if (!termsAccepted) {
    return (
      <SellerTermsModal
        open
        onAccept={() => setTermsAccepted(true)}
        onCancel={() => navigate('/')}
      />
    );
  }

  if (loading) return <PageLoader />;

  if (loadError) {
    return (
      <div className="mx-auto max-w-2xl space-y-3">
        <Alert kind="error">{loadError}</Alert>
        <Link to="/my-listings" className="btn-secondary"><ArrowLeft className="h-4 w-4" /> Về tin đăng của tôi</Link>
      </div>
    );
  }

  if (locked) {
    return (
      <div className="mx-auto max-w-2xl space-y-3">
        <Alert kind="info">
          Tin này đang ở trạng thái “{locked === 'reserved' ? 'đang giữ chỗ (có đơn hàng)' : locked === 'sold' ? 'đã bán' : 'đã bị gỡ'}” nên không thể chỉnh sửa.
        </Alert>
        <Link to="/my-listings" className="btn-secondary"><ArrowLeft className="h-4 w-4" /> Về tin đăng của tôi</Link>
      </div>
    );
  }

  // Hồ sơ người bán bắt buộc: SĐT + Facebook + tài khoản ngân hàng
  const checklist = [
    { label: 'Số điện thoại', ok: Boolean(contact?.phone?.trim()) },
    { label: 'Facebook cá nhân', ok: Boolean(profile?.facebook_url?.trim()) },
    { label: 'Tài khoản ngân hàng nhận tiền', ok: accounts.length > 0 },
  ];
  if (checklist.some((c) => !c.ok)) {
    return (
      <div className="card mx-auto mt-6 max-w-lg space-y-4 p-6">
        <div className="flex items-start gap-2.5">
          <AlertTriangle size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
          <div>
            <h1 className="text-lg font-semibold">Hoàn tất hồ sơ trước khi đăng tin</h1>
            <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">Cần đủ 3 mục sau để xác minh người bán.</p>
          </div>
        </div>
        <ul className="space-y-2 text-sm">
          {checklist.map((c) => (
            <li key={c.label} className="flex items-center gap-2">
              {c.ok ? <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /> : <XCircle className="h-4 w-4 text-red-500" />}
              <span className={c.ok ? 'text-neutral-500 dark:text-neutral-400 line-through' : 'font-medium text-neutral-900 dark:text-neutral-100'}>{c.label}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">Tên chủ tài khoản ngân hàng phải khớp tên Facebook cá nhân.</p>
        <Link to="/settings" className="btn-primary w-full"><Landmark className="h-4 w-4" /> Mở Cài đặt tài khoản</Link>
      </div>
    );
  }

  const show = (key: string) => (submitted ? errors[key] : undefined);
  const busy = saving !== null;

  return (
    <form onSubmit={onSubmit} className="mx-auto max-w-3xl space-y-6" noValidate>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{isEdit ? 'Sửa tin đăng' : 'Đăng bán sản phẩm'}</h1>
        <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">Ảnh rõ, mô tả đúng giúp bán nhanh và tránh khiếu nại.</p>
      </div>

      {listingStatus === 'rejected' && rejectionReason && (
        <Alert kind="error"><strong>Tin chưa được duyệt:</strong> {rejectionReason}. Hãy sửa lại rồi gửi duyệt.</Alert>
      )}
      {listingStatus === 'pending_review' && <Alert kind="info">Tin đang chờ duyệt. Bạn vẫn có thể sửa trước khi hiển thị.</Alert>}
      {!canAutoApprove && listingStatus !== 'rejected' && listingStatus !== 'pending_review' && (
        <Alert kind="info">Tin mới cần duyệt ảnh xác thực trước khi hiển thị. Nếu sửa nội dung, ảnh hoặc tài khoản nhận tiền, tin sẽ cần duyệt lại.</Alert>
      )}

      <NotificationHint />

      {/* Ảnh */}
      <section className="card space-y-3 p-5 sm:p-6">
        <div className="flex items-baseline justify-between">
          <h2 className="text-base font-semibold">Hình ảnh <span className="text-red-500">*</span></h2>
          <span className="text-xs text-neutral-500 dark:text-neutral-400">{images.length}/{MAX_IMAGES} ảnh · ảnh đầu tiên là ảnh bìa</span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {images.map((img, index) => (
            <div key={img.key} className="overflow-hidden rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800/60">
              <div className="relative aspect-square">
                <img src={img.preview} alt={`Ảnh ${index + 1}`} className="h-full w-full object-cover" />
                {index === 0 && <span className="absolute left-2 top-2 rounded-md bg-neutral-900/80 px-1.5 py-0.5 text-[11px] font-medium text-white">Ảnh bìa</span>}
                <button
                  type="button"
                  onClick={() => removeImage(img.key)}
                  aria-label={`Xóa ảnh ${index + 1}`}
                  className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-white/95 dark:bg-neutral-900/95 text-neutral-700 dark:text-neutral-200 shadow hover:bg-white dark:hover:bg-neutral-800"
                >
                  <X className="h-4 w-4" />
                </button>
                {img.state === 'uploading' && (
                  <div className="absolute inset-x-0 bottom-0 bg-white/90 dark:bg-neutral-900/90 px-2 py-1.5">
                    <div className="h-1.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-700">
                      <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${img.progress}%` }} />
                    </div>
                  </div>
                )}
                {img.state === 'error' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/90 dark:bg-neutral-900/90 p-2 text-center">
                    <p className="line-clamp-2 text-xs text-red-600 dark:text-red-400">{img.error}</p>
                    {img.file && (
                      <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={() => void startUpload(img.key, img.file!)}>
                        <RefreshCw className="h-3.5 w-3.5" /> Thử lại
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div className="flex justify-between border-t border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-1 py-1">
                <button type="button" className="btn-ghost px-2 py-1" disabled={index === 0} onClick={() => moveImage(index, -1)} aria-label="Chuyển ảnh sang trái">
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <button type="button" className="btn-ghost px-2 py-1" disabled={index === images.length - 1} onClick={() => moveImage(index, 1)} aria-label="Chuyển ảnh sang phải">
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}

          {images.length < MAX_IMAGES && (
            <label className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-black/15 bg-white text-[#6E6E73] transition-colors hover:border-[#0071E3] hover:bg-[#0071E3]/[0.04] hover:text-[#0071E3] dark:border-white/20 dark:bg-black/40 dark:text-[#A1A1A6] dark:hover:border-[#2997FF] dark:hover:bg-[#2997FF]/10 dark:hover:text-[#2997FF]">
              <ImagePlus className="h-6 w-6" />
              <span className="text-xs font-medium">Thêm ảnh</span>
              <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple className="sr-only" onChange={onPickFiles} />
            </label>
          )}
        </div>
        {imageNotice && <p className="text-xs text-amber-700 dark:text-amber-300">{imageNotice}</p>}
        {show('images') && <p className="text-xs text-red-600 dark:text-red-400">{show('images')}</p>}
      </section>

      {/* Ảnh xác thực chính chủ */}
      <section className="card space-y-3 p-5 sm:p-6">
        <h2 className="text-base font-semibold">Ảnh xác thực chính chủ <span className="text-red-500">*</span></h2>
        <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/50 p-3 text-sm text-amber-900 dark:text-amber-200">
          <p><strong>Chụp sản phẩm cạnh giấy viết tay</strong> ghi rõ <strong>“VAHA + Ngày hôm nay + Tên Facebook”</strong>.</p>
          <p className="mt-1 text-xs">Ví dụ: <span className="font-mono font-semibold">VAHA {new Date().toLocaleDateString('vi-VN')} Nguyễn Văn A</span>. Chữ rõ nét, cùng khung hình với sản phẩm.</p>
        </div>

        {verification ? (
          <div className="flex flex-wrap items-start gap-3">
            <div className="relative h-40 w-40 shrink-0 overflow-hidden rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800/60">
              <img src={verification.preview} alt="Ảnh xác thực chính chủ" className="h-full w-full object-cover" />
              {verification.state === 'uploading' && (
                <div className="absolute inset-x-0 bottom-0 bg-white/90 dark:bg-neutral-900/90 px-2 py-1.5">
                  <div className="h-1.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-700"><div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${verification.progress}%` }} /></div>
                </div>
              )}
            </div>
            <div className="space-y-2 text-sm">
              {verification.state === 'done' && <p className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="h-4 w-4" /> Đã tải lên</p>}
              {verification.state === 'error' && <p className="text-red-600 dark:text-red-400">{verification.error}</p>}
              <div className="flex flex-wrap gap-2">
                <label className="btn-secondary cursor-pointer">
                  <Camera className="h-4 w-4" /> Chọn ảnh khác
                  <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" className="sr-only" onChange={onPickVerification} />
                </label>
                <button type="button" className="btn-ghost" onClick={removeVerification}>Xóa</button>
              </div>
            </div>
          </div>
        ) : (
          <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-black/15 bg-white px-4 py-8 text-[#6E6E73] transition-colors hover:border-[#0071E3] hover:bg-[#0071E3]/[0.04] hover:text-[#0071E3] dark:border-white/20 dark:bg-black/40 dark:text-[#A1A1A6] dark:hover:border-[#2997FF] dark:hover:bg-[#2997FF]/10 dark:hover:text-[#2997FF]">
            <Camera className="h-6 w-6" />
            <span className="text-sm font-medium">Tải ảnh xác thực chính chủ</span>
            <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" className="sr-only" onChange={onPickVerification} />
          </label>
        )}
        {verificationNotice && <p className="text-xs text-amber-700 dark:text-amber-300">{verificationNotice}</p>}
        {show('verification') && <p className="text-xs text-red-600 dark:text-red-400">{show('verification')}</p>}
      </section>

      {/* Thông tin sản phẩm */}
      <section className="card space-y-4 p-5 sm:p-6">
        <h2 className="text-base font-semibold">Thông tin sản phẩm</h2>

        <Field label="Tiêu đề" htmlFor="title" required error={contentErrors.title ?? show('title')} hint="Ghi rõ hãng + model, ví dụ: Sennheiser HD 650 fullbox.">
          <input id="title" className="input" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Phân loại" htmlFor="category" required error={show('category')}>
            <select id="category" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">— Chọn phân loại —</option>
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Thương hiệu" htmlFor="brand" error={contentErrors.brand ?? show('brand')} hint="Không bắt buộc.">
            <input id="brand" className="input" value={brand} maxLength={60} onChange={(e) => setBrand(e.target.value)} />
          </Field>
        </div>

        <fieldset>
          <legend className="label">Tình trạng ngoại hình <span className="text-red-500">*</span></legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {LISTING_CONDITIONS.map((c) => (
              <label
                key={c.id}
                className={`cursor-pointer rounded-lg border p-3 transition-colors ${
                  condition === c.id ? 'border-brand-600 dark:border-brand-500 bg-brand-50 dark:bg-brand-900/40 ring-1 ring-brand-600' : 'border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800'
                }`}
              >
                <input type="radio" name="condition" value={c.id} checked={condition === c.id} onChange={() => setCondition(c.id)} className="sr-only" />
                <span className="block text-sm font-medium text-neutral-900 dark:text-neutral-100">{c.label}</span>
                <span className="block text-xs text-neutral-500 dark:text-neutral-400">{c.hint}</span>
              </label>
            ))}
          </div>
          {show('condition') && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{show('condition')}</p>}
        </fieldset>

        <Field label="Tình trạng hộp & phụ kiện" htmlFor="box">
          <select id="box" className="input" value={boxStatus} onChange={(e) => setBoxStatus(e.target.value as BoxStatus)}>
            {BOX_STATUS_OPTIONS.map((o) => (
              <option key={o.id} value={o.id}>{o.label}</option>
            ))}
          </select>
        </Field>

        <Field label="Mô tả chi tiết" htmlFor="description" required error={contentErrors.description ?? show('description')} hint={`${description.trim().length}/5000 ký tự. Nêu rõ lý do bán, thời gian sử dụng, lỗi (nếu có).`}>
          <textarea id="description" rows={6} className="input" value={description} maxLength={5000} onChange={(e) => setDescription(e.target.value)} />
        </Field>
      </section>

      {/* Giá */}
      <section className="card space-y-4 p-5 sm:p-6">
        <h2 className="text-base font-semibold">Giá bán</h2>
        <Field label="Giá bán (VNĐ)" htmlFor="price" required error={show('price')}>
          <div className="relative">
            <input
              id="price"
              className="input pr-12 text-right font-mono"
              inputMode="numeric"
              autoComplete="off"
              placeholder="0"
              value={priceText ? new Intl.NumberFormat('vi-VN').format(parseInt(priceText, 10)) : ''}
              onChange={(e) => setPriceText(e.target.value.replace(/\D/g, '').slice(0, 10))}
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-neutral-400 dark:text-neutral-500">đ</span>
          </div>
        </Field>

        {hadAdminDiscount && (
          <Alert kind="info">Tin này đang có giá ưu đãi do Admin đặt. Nếu bạn đổi giá bán, giá ưu đãi (gạch ngang) sẽ tự động được gỡ.</Alert>
        )}

        {(!fees || fees.platformFee === 0) ? (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-200">
            <strong>Miễn phí 0%:</strong> Người bán nhận đủ 100% giá bán, người mua trả đúng giá niêm yết.
          </div>
        ) : (
          <div className="rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-900 dark:border-blue-800/70 dark:bg-blue-950/40 dark:text-blue-200">
            <strong>Phí trung gian hiện hành {(fees.feeRateBp / 100).toFixed(fees.feeRateBp % 100 === 0 ? 0 : 2)}%:</strong>{' '}
            {fees.isFeeCapped ? `Đã áp trần tối đa ${formatVND(fees.feeCapVnd)}.` : 'Tính theo cấu hình sàn hiện tại.'}
          </div>
        )}

        <dl className="divide-y divide-neutral-100 rounded-lg border border-neutral-200 bg-neutral-50 text-sm tabular-nums dark:divide-neutral-800 dark:border-neutral-800 dark:bg-neutral-800/60">
          <div className="flex justify-between px-4 py-2.5">
            <dt className="text-neutral-600 dark:text-neutral-400">Giá niêm yết</dt>
            <dd className="font-medium text-neutral-900 dark:text-neutral-100">{fees ? formatVND(fees.listPrice) : '—'}</dd>
          </div>
          <div className="flex justify-between gap-2 px-4 py-2.5">
            <dt className="text-neutral-600 dark:text-neutral-400">Phí trung gian bạn chịu</dt>
            <dd className={`font-medium ${!fees || fees.sellerFee === 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-neutral-900 dark:text-neutral-100'}`}>
              {!fees || fees.sellerFee === 0 ? 'Miễn phí (0₫)' : formatVND(fees.sellerFee)}
            </dd>
          </div>
          <div className="flex justify-between px-4 py-3">
            <dt className="font-medium text-neutral-900 dark:text-neutral-100">Bạn thực nhận</dt>
            <dd className="text-base font-semibold text-brand-800 dark:text-brand-300">{fees ? formatVND(fees.sellerReceives) : '—'}</dd>
          </div>
        </dl>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          Người mua chuyển tiền vào tài khoản trung gian. Sau khi họ xác nhận nhận hàng, sàn chuyển số tiền thực nhận cho bạn.
        </p>
      </section>

      {/* Giao nhận */}
      <section className="card space-y-4 p-5 sm:p-6">
        <h2 className="text-base font-semibold">Hình thức giao nhận</h2>
        <Field label="Khu vực giao dịch trực tiếp" htmlFor="province" hint="Bỏ trống nếu bạn chỉ gửi hàng, không gặp trực tiếp.">
          <select id="province" className="input" value={province} onChange={(e) => setProvince(e.target.value)}>
            <option value="">— Không giao dịch trực tiếp —</option>
            {PROVINCES.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
        </Field>

        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-neutral-200 dark:border-neutral-800 p-3 hover:bg-neutral-50 dark:hover:bg-neutral-800">
          <input type="checkbox" checked={shipCod} onChange={(e) => setShipCod(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-neutral-300 dark:border-neutral-700 text-brand-700 dark:text-brand-400" />
          <span>
            <span className="flex items-center gap-1.5 text-sm font-medium text-neutral-900 dark:text-neutral-100"><Truck className="h-4 w-4 text-neutral-400 dark:text-neutral-500" /> Gửi hàng toàn quốc — người mua trả phí giao hàng</span>
            <span className="mt-0.5 block text-xs text-neutral-500 dark:text-neutral-400">Người mua tự trả phí giao hàng cho bưu tá (không gộp vào tiền trung gian).</span>
          </span>
        </label>
        {show('delivery') && <p className="text-xs text-red-600 dark:text-red-400">{show('delivery')}</p>}
      </section>

      {/* Tài khoản nhận tiền */}
      <section className="card space-y-3 p-5 sm:p-6">
        <h2 className="text-base font-semibold">Tài khoản ngân hàng nhận tiền <span className="text-red-500">*</span></h2>
        {accounts.length === 0 ? (
          <div className="rounded-lg border border-dashed border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/50 p-4">
            <p className="flex items-center gap-2 text-sm font-medium text-amber-900 dark:text-amber-200"><AlertTriangle className="h-4 w-4" /> Bạn chưa có tài khoản ngân hàng nào.</p>
            <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">Cần thêm ít nhất một tài khoản trong Cài đặt để nhận tiền sau khi bán.</p>
            <Link to="/settings" className="btn-primary mt-3"><Landmark className="h-4 w-4" /> Đến Cài đặt tài khoản</Link>
          </div>
        ) : (
          <Field label="Chọn tài khoản" htmlFor="bank" error={show('bank')} hint="Muốn thêm tài khoản khác? Vào Cài đặt tài khoản.">
            <select id="bank" className="input" value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.bank_name} · {a.account_number} · {a.account_name}{a.is_default ? ' (mặc định)' : ''}
                </option>
              ))}
            </select>
          </Field>
        )}
      </section>

      {isEdit && (listingStatus === 'active' || listingStatus === 'hidden') && (
        <section className="card p-5 sm:p-6">
          <Field label="Trạng thái tin" htmlFor="status">
            <select id="status" className="input" value={status} onChange={(e) => setStatus(e.target.value as EditableStatus)}>
              {(Object.keys(STATUS_LABEL) as EditableStatus[]).map((s) => (
                <option key={s} value={s}>{STATUS_LABEL[s]}</option>
              ))}
            </select>
          </Field>
        </section>
      )}

      {saveError && <Alert kind="error">{saveError}</Alert>}
      {submitted && Object.keys(errors).length > 0 && <Alert kind="error">Vui lòng kiểm tra lại các mục được đánh dấu đỏ.</Alert>}

      <p className="text-xs text-neutral-500 dark:text-neutral-400">
        Đăng tin đồng nghĩa đồng ý với{' '}
        <Link to="/terms" className="font-medium text-brand-700 hover:underline dark:text-brand-400">
          Điều khoản sử dụng
        </Link>
        .
      </p>

      <div className="sticky bottom-0 flex flex-col-reverse gap-2 border-t border-neutral-200 bg-white/95 py-3 backdrop-blur dark:border-neutral-800 dark:bg-neutral-950/95 sm:static sm:flex-row sm:justify-end sm:border-0 sm:bg-transparent sm:p-0">
        <Link to="/my-listings" className="btn-ghost">Hủy</Link>
        {isEdit && listingStatus !== 'draft' ? (
          <button type="submit" className="btn-primary" disabled={busy}>
            {saving === 'save' && <Loader2 className="h-4 w-4 animate-spin" />}{' '}
            {listingStatus === 'rejected' || listingStatus === 'pending_review' ? (canAutoApprove ? 'Lưu & đăng' : 'Lưu & gửi duyệt lại') : 'Lưu thay đổi'}
          </button>
        ) : (
          <>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => void save('draft', 'draft')}>
              {saving === 'draft' && <Loader2 className="h-4 w-4 animate-spin" />} Lưu nháp
            </button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {saving === 'publish' && <Loader2 className="h-4 w-4 animate-spin" />} {canAutoApprove ? 'Đăng bán' : 'Gửi duyệt'}
            </button>
          </>
        )}
      </div>
    </form>
  );
}
