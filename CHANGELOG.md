# Lịch sử thay đổi (Changelog)

Tài liệu ghi nhận các thay đổi chính của dự án **VAHA Market**.

## [2.1.6]

### Tối ưu SEO & lập chỉ mục Google Search
- **Sitemap XML động** (`api/sitemap.ts`, `vercel.json`, `public/robots.txt`):
  - Tự động sinh `/sitemap.xml` gồm trang chủ, các danh mục sản phẩm chính, `/transparency`, `/support`, `/terms` và toàn bộ tin đang bán (kèm thẻ ảnh `image:image` và thời gian cập nhật `lastmod`).
  - Khai báo `Sitemap: https://vahamarket.vercel.app/sitemap.xml` và chặn `/api/` trong `public/robots.txt`; gắn `X-Robots-Tag: noindex, nofollow` cùng siêu dữ liệu giá sản phẩm (`og:type=product`) cho `api/og-listing.ts`.
- **Siêu dữ liệu động, Canonical & dữ liệu cấu trúc Schema.org** (`index.html`, `src/hooks/useDocumentTitle.ts`, `Home.tsx`, `ListingDetail.tsx`, `SellerProfile.tsx`, `Transparency.tsx`, `Support.tsx`, `Terms.tsx`, `App.tsx`, `RequireAuth.tsx`):
  - Sửa lỗi cố định `<link rel="canonical">` về trang chủ: cập nhật động `title`, `meta description`, `canonical`, `robots` và thẻ Open Graph theo từng đường dẫn.
  - Bổ sung JSON-LD `WebSite` (kèm `SearchAction`) và `Organization` trong `index.html`; JSON-LD `Product` + `Offer` + `BreadcrumbList` trên trang chi tiết sản phẩm; `ProfilePage` + `Person` trên gian hàng người bán.
  - Tự động đặt `noindex, nofollow` cho trang 404, kết quả tìm kiếm/lọc tổ hợp, tin không còn tồn tại/đang ẩn, hồ sơ bị khóa và các trang yêu cầu đăng nhập để tránh lỗi Soft-404.
  - Bổ sung nội dung `<noscript>` cơ bản trong `index.html` và nâng cache Service Worker lên `vaha-market-shell-v216`.

## [2.1.5]

### Nhận diện thiết bị di động & nút tải ứng dụng Android (APK)
- **Nhận diện nền tảng di động** (`src/lib/pwa.ts`, `src/constants/appDownload.ts`):
  - Tự động phát hiện thiết bị Android, iOS, di động khác và trạng thái đang chạy trong ứng dụng gốc (Capacitor) hoặc PWA độc lập để tránh hiển thị lặp.
- **Thanh tải ứng dụng thông minh & liên kết đồng bộ** (`src/components/AppDownloadBanner.tsx`, `Layout.tsx`, `Navbar.tsx`):
  - Hiển thị thanh gợi ý tối giản ngay dưới thanh điều hướng cho người dùng điện thoại: cung cấp nút **Tải APK** trực tiếp (`v0.0.1-beta`) trên Android và hướng dẫn thêm vào Màn hình chính trên iOS; hỗ trợ đóng gọn (ghi nhớ 7 ngày).
  - Bổ sung liên kết **Tải app Android (APK)** trong menu di động, chân trang và liên kết chéo sang kho mã nguồn [VAHAMarketApp](https://github.com/NTCHuy/VAHAMarketApp) trong `README.md`.
- **Service Worker**: nâng bộ nhớ đệm shell lên `vaha-market-shell-v215`.

## [2.1.4]

### Thiết kế lại giao diện phong cách Apple Store tối giản
- **Bảng màu & Typography đồng bộ** (`tailwind.config.js`, `src/index.css`, `index.html`, `public/theme-init.js`, `ThemeContext.tsx`, `manifest.webmanifest`):
  - Chế độ Sáng dùng nền `#FBFBFD`, bề mặt `#F5F5F7`, chữ đen than `#1D1D1F`; chế độ Tối dùng nền `#000000`, bề mặt `#161617`, chữ `#F5F5F7`.
  - Chuẩn hóa một màu nhấn duy nhất `#0071E3` (`#2997FF` trên nền tối), nén tracking tiêu đề (`-0.03em`), viền siêu mảnh thay cho khung dày hay đổ bóng nặng, bo góc lớn (`rounded-2xl`, `rounded-3xl`, `rounded-full`).
- **Thanh điều hướng kính mờ & Chân trang** (`Navbar.tsx`, `Layout.tsx`, `NotificationBell.tsx`):
  - Navbar kính mờ (`backdrop-blur-xl`), loại bỏ huy hiệu dư thừa và icon nhiều màu; giữ nguyên bố cục gọn trên màn hình nhỏ và quy tắc chấm thông báo chỉ hiện khi có thông báo chưa đọc.
  - Mở rộng khoảng trắng trang chính và chân trang trên nền `#F5F5F7` / `#161617`.
- **Trưng bày sản phẩm thoáng sạch** (`Home.tsx`, `ListingDetail.tsx`, `SellerProfile.tsx`, `Skeletons.tsx`):
  - Tinh giản `ListingCard`: bỏ nhãn dán đè lên ảnh, bỏ thẻ giảm giá đỏ và hai dòng dấu tích xanh lặp lại; mở rộng khoảng cách lưới ảnh để ảnh sản phẩm nổi bật tự nhiên.
  - Trang chi tiết `ListingDetail`: thư viện ảnh bo góc lớn `rounded-3xl` trên nền tương phản sạch, chuyển tab dạng viên thuốc, bảng giá và khung đặt mua tinh gọn.
- **Đồng bộ thành phần phụ & trang thứ cấp** (`ui.tsx`, `PriceTag.tsx`, `PriceBreakdown.tsx`, `BuyerProtectionSteps.tsx`, `ModBadge.tsx`, `BuyDialog.tsx`, `SellerTermsModal.tsx`, `ReportListingModal.tsx`, `Support.tsx`, `Transparency.tsx`, `Terms.tsx`, `Messages.tsx`, `Orders.tsx`, `SavedListings.tsx`, `Notifications.tsx`, `public/sw.js`):
  - Cập nhật hộp thoại kính mờ, nhãn trạng thái dịu mắt, thông báo nổi và trang ngoại tuyến `v214` theo cùng ngôn ngữ thiết kế.

## [2.1.3]

### Vá bảo mật toàn diện, chống lạm dụng & ổn định giao diện sau kiểm toán
- **CSDL & Bảo mật lõi** (`supabase/migrations/021_v213_audit_security_fixes.sql`):
  - **Sửa lỗi gửi email giao dịch**: sửa cú pháp `extensions.net.http_post` thành `net.http_post`, kiểm tra URL `https://`, che số tài khoản ngân hàng trong email giải ngân/hoàn tiền, sửa số tiền hoàn với đơn `UNDERPAID` và bỏ qua email duyệt tin nếu tài khoản người bán đã bị khóa.
  - **Chống vượt khóa định danh & hậu kiểm**: bổ sung trạng thái `hidden` (khi đã từng duyệt) vào `identity_locked`, thêm trigger khóa đổi/xóa `profile_contacts.phone`, chặn xóa tài khoản ngân hàng cuối cùng khi đang bị khóa định danh, bổ sung kiểm duyệt `province`/`category` và mở rộng kiểm tra cột thay đổi để tránh lách duyệt lại tin.
  - **Chống DoS giữ chỗ, kẹt đơn & lạm dụng Escrow**: giới hạn tối đa 3 đơn `PENDING_PAYMENT` đồng thời (8 đơn/giờ, cooldown 5 phút sau hủy cùng tin); mở rộng `admin_force_refund_order` để cứu các đơn thanh toán thiếu đang treo tiền; kiểm tra trạng thái Ban của cả người bán trong `create_order`/`admin_review_listing`, không hồi sinh tin của người bán bị Ban khi đơn hết hạn/hủy, và chặn `mark_shipped` sau hạn 48 giờ hoặc từ tài khoản bị Ban.
  - **Thanh toán & Kế toán**: kiểm tra `expires_at` trong `process_bank_transaction`, tự đóng cảnh báo `UNDERPAID` cũ khi đơn thanh toán đủ, và điều chỉnh `paid_amount` khi xử lý `OVERPAID` để tránh hoàn tiền trùng.
  - **Chống đầu độc Blacklist & ẩn dữ liệu nhạy cảm**: chặn tài khoản bị khóa bơm `visitor_id` vào `banned_entities`; không tự động Ban oan chỉ dựa vào trùng fingerprint (ghi cờ `SUSPECTED_BANNED_DEVICE` cho Admin xác minh); chuẩn hóa SĐT (`+84`/`0`) và URL Facebook (`m.`/`fb.com`/query); thu hẹp quyền `SELECT` cột với `anon` (ẩn `ban_reason`, `warning_count`, `banned_by`, `reviewed_by`, `updated_by`); đóng nhánh `is_admin()` khỏi RLS đọc chat trực tiếp (bắt buộc qua RPC có Audit Log) và đồng bộ lại tên sự kiện `admin_list_audit_logs`.
- **Edge Functions, API & PWA**:
  - `send-web-push`: áp dụng allowlist máy chủ Push hợp lệ (FCM, Mozilla, Apple, Windows), đặt `redirect: 'error'`, `AbortSignal.timeout(8000)`, hủy luồng body chống OOM và tự xóa cache khóa VAPID nếu khởi tạo lỗi.
  - `sepay-webhook`: từ chối giao dịch `amount <= 0` và áp dụng cơ chế fail-closed (HTTP 500) nếu chưa đặt `SEPAY_ALLOWED_ACCOUNTS`.
  - `send-order-email`: che số tài khoản phòng ngừa, thêm timeout kết nối SMTP và gọi `transporter.close()` sau khi gửi.
  - `api/og-listing.ts`: tương thích khóa mới `sb_publishable_` (chỉ gửi `Authorization: Bearer` khi khóa là JWT 3 phần), thêm timeout 4 giây và đặt `Cache-Control: no-store` khi lỗi/fallback.
  - `public/sw.js`: nâng cache lên `v213` và chặn chuyển hướng `\\` / ngoài origin.
- **Giao diện Frontend & Trải nghiệm**:
  - Vá rò rỉ danh sách tài khoản ngân hàng người dùng khi Admin mở `/settings` và lỗi đăng tin tại `/sell` (`AccountSettings.tsx`, `CreateListing.tsx`).
  - Loại bỏ `localStorage`-first bypass ở `fingerprint.ts` và nạp động `@fingerprintjs/fingerprintjs` để giảm kích thước bundle khởi đầu.
  - Vá lỗi HTML5 `step` chặn nhập giá trả giá / giá săn kèo (`Messages.tsx`, `SavedSearches.tsx`); sửa hiển thị phí động ở `PriceBreakdown.tsx`, `CreateListing.tsx`, `OrderDetail.tsx` và lỗi giá gạch ngang Mod giả ở `money.ts`.
  - Sửa UX chuyển bổ sung cho đơn `UNDERPAID` (`OrderDetail.tsx`); vá race condition đổi hội thoại và giữ lịch sử tin cũ khi nhận tin Realtime (`Messages.tsx`); vá bão tái kết nối Realtime trong `NotificationContext.tsx`; sửa kẹt nút sau khi cảnh báo ở `ReviewTab.tsx`; ngừng lặp Audit Log trong `AdminChatViewerModal.tsx`; bổ sung xác nhận 2 bước khi Gỡ khóa (`BansTab.tsx`, `MemberDetailModal.tsx`) và đồng bộ URL tìm kiếm trên `Home.tsx`.

## [2.1.2]

### Thông báo nền Web Push (không cần mở tab) & Sửa chấm trên icon chuông
- **Hệ thống thông báo nền Web Push (VAPID)** (`supabase/migrations/020_v212_web_push_notifications.sql`, `supabase/functions/send-web-push/index.ts`, `public/sw.js`, `src/lib/push.ts`, `NotificationContext.tsx`):
  - Lưu đăng ký thiết bị vào `push_subscriptions` (tối đa 10 thiết bị/tài khoản, chống SSRF endpoint, tự dọn subscription hết hạn `404`/`410`).
  - Tự động đẩy Web Push qua `pg_net` (`net.http_post`) + Edge Function `send-web-push` (Web Crypto RFC 8291 `aes128gcm` + RFC 8292 VAPID thuần gốc, không phụ thuộc polyfill Node) cho toàn bộ thông báo mới trên `user_notifications` (đơn hàng, duyệt/hết hạn tin, giảm giá, đánh giá, trả giá, săn kèo) và tin nhắn chat mới (`chat_messages`), giúp người dùng nhận thông báo ngay cả khi đã đóng trình duyệt hoặc tắt app PWA.
  - Service Worker (`v212`) luôn hiển thị thông báo tuân thủ `userVisibleOnly` (tránh bị Safari/Chrome thu hồi quyền push, tắt tiếng khi đang mở trực tiếp tab) và mở thẳng đúng trang liên quan khi bấm vào thông báo.
- **Sửa chấm trạng thái trên icon chuông** (`NotificationBell.tsx`):
  - Bỏ dấu chấm xanh khi không có thông báo mới; biểu tượng chuông nay chỉ hiển thị dấu chấm/số đỏ khi thực sự có thông báo chưa đọc (`dbUnreadCount > 0`).

## [2.1.1]

### Sửa lỗi giao diện Mobile
- **Sửa lỗi mất nút menu (hamburger) trên điện thoại** (`Navbar.tsx`, `NotificationBell.tsx`):
  - Giảm số phần tử thừa trên thanh đầu trang màn hình nhỏ (`< 640px`), đưa *Tin đã lưu* và *Chuyển giao diện Sáng/Tối* vào menu thả xuống trên mobile (vẫn hiển thị trực tiếp từ `sm` trở lên), thu gọn nút *Đăng bán* thành biểu tượng `+` ở `< 640px` để không vỡ 2 dòng.
  - Cố định kích thước `32×32px` cho nút *Hộp thư* và *Chuông thông báo* (badge số chưa đọc đặt góc trên phải) nên không làm phình chiều rộng thanh đầu trang và luôn giữ nút menu hiển thị đầy đủ từ màn hình `320px`.
  - Bổ sung cuộn dọc (`max-h-[calc(100vh-3.5rem)] overflow-y-auto`) cho menu mobile để không bị cắt các mục cuối trên màn hình ngắn.

## [2.1.0]

### Hoàn thiện trải nghiệm & Tối ưu chi tiết (Polish)
- **Điều hướng responsive** (`Navbar.tsx`): bổ sung `whitespace-nowrap`, tối ưu breakpoint thanh điều hướng (`lg`) tránh tràn chữ trên tablet và đặt nút **Hộp thư** truy cập nhanh ngay trên thanh công cụ cho mobile/tablet.
- **Tránh nhập nhầm giá tiền** (`Messages.tsx`, `SavedSearches.tsx`): hiển thị xem trước số tiền VNĐ đã định dạng (và % giảm so với giá niêm yết khi trả giá) trực tiếp dưới ô nhập.
- **Đồng bộ giá chốt trên Mobile** (`ListingDetail.tsx`): thanh đặt mua cố định phía dưới tự hiển thị đúng mức giá đã thỏa thuận khi người mua có đề nghị giá được chấp nhận; danh sách sản phẩm tương tự ưu tiên sắp theo `bumped_at`.
- **Thông báo & Quản lý tin trực quan hơn** (`notifications.ts`, `NotificationBell.tsx`, `Notifications.tsx`, `MyListings.tsx`): hiển thị thời gian tương đối (*Vừa xong*, *X phút trước*, *X giờ trước*), gắn liên kết trực tiếp từ tiêu đề tin và hiển thị số lần đã làm mới.
- **An toàn CSP & Độ bền khớp từ khóa** (`public/sw.js`, `019_v209_notifications_lifecycle_alerts.sql`): loại bỏ hoàn toàn inline JS trong trang offline dự phòng (nâng cache SW lên `v210`) và bổ sung fallback `unaccent` trong trigger khớp từ khóa săn kèo.

## [2.0.9]

### Hộp chuông thông báo DB, Vòng đời tin đăng, Săn kèo & PWA cơ bản
- **Hộp chuông thông báo lưu trong DB** (`supabase/migrations/019_v209_notifications_lifecycle_alerts.sql`, `NotificationContext.tsx`, `NotificationBell.tsx`, `Notifications.tsx`):
  - Lưu lịch sử thông báo (`user_notifications`) cho đơn hàng, duyệt/từ chối/gỡ/hết hạn tin, giảm giá tin đã lưu, đánh giá & phản hồi, đề nghị trả giá và từ khóa săn kèo.
  - Bổ sung popover chuông thông báo ngay trên Navbar và trang `/notifications` kèm bộ lọc theo loại, chưa đọc và nút đánh dấu đã đọc.
- **Vòng đời tin đăng** (`MyListings.tsx`, `Home.tsx`, `lifecycle.ts`):
  - Bổ sung `bumped_at`, `bump_count`, `expires_at` (45 ngày) và `expired_at` cho `listings`; mặc định sắp xếp trang chủ theo `bumped_at` mới nhất.
  - Người bán có thể bấm **Làm mới tin** (3 ngày/lần) và **Gia hạn & Mở bán lại** các tin bị tự ẩn sau 45 ngày (`expire_stale_listings()`).
- **Theo dõi từ khóa / Săn kèo** (`SavedSearches.tsx`, `Home.tsx`):
  - Tự động khớp tin mới được duyệt theo tiếng Việt không dấu (`search_text`), danh mục, khu vực và giá tối đa; gửi thông báo Realtime + DB ngay khi tin mở bán.
  - Cho phép lưu nhanh từ khóa ngay trên kết quả tìm kiếm trang chủ và quản lý tối đa 15 từ khóa tại `/alerts`.
- **PWA cơ bản** (`public/manifest.webmanifest`, `public/sw.js`, `index.html`, `vercel.json`, `pwa.ts`):
  - Hỗ trợ cài đặt ứng dụng ra màn hình chính trên điện thoại và máy tính (`Cài ứng dụng` khi trình duyệt hỗ trợ), kèm Service Worker Network-First an toàn (không cache API/Supabase).

## [2.0.8]

### Hệ thống Chat nội bộ & Trả giá (Make an Offer)
- **CSDL, Bảo mật & Realtime** (`supabase/migrations/018_v208_chat_and_offers.sql`):
  - Thêm các bảng `conversations`, `price_offers`, `chat_messages`, `chat_reports` cùng cột `orders.offer_id`; bật RLS và đồng bộ Realtime trên `conversations` và `chat_messages`.
  - Áp dụng bộ lọc chống dẫn dụ giao dịch ngoài sàn (`listing_text_violation`), giới hạn tốc độ gửi tin (20 tin/phút) và gửi đề nghị trả giá (10 lần/giờ/hội thoại).
  - Cập nhật `create_order` hỗ trợ `p_offer_id` để tạo đơn Escrow đúng theo mức giá đã chốt (hiệu lực 24 giờ) và tự động hủy các đề nghị giá còn mở khác trên cùng sản phẩm.
- **Hộp thư & Thương lượng giá** (`ChatContext.tsx`, `Messages.tsx`, `BuyDialog.tsx`, `Navbar.tsx`, `ListingDetail.tsx`, `OrderDetail.tsx`):
  - Tích hợp trang hộp thư 2 cột (`/messages`, `/messages/:conversationId`) kèm bộ lọc (`Tất cả`, `Chưa đọc`, `Đang trả giá`), đếm số tin chưa đọc trên Navbar và Toast Realtime tối ưu trên 1 kênh duy nhất.
  - Hỗ trợ gửi đề nghị giá / đề xuất giá lại (tối thiểu 30% giá niêm yết), chấp nhận/từ chối/hủy trong 24 giờ và nút đặt mua ngay theo giá đã chốt cả trong hộp thư lẫn trang chi tiết sản phẩm.
  - Hỗ trợ chặn/bỏ chặn, báo cáo hội thoại và mở nhanh phòng chat ngay từ chi tiết đơn hàng (`OrderDetail.tsx`).
- **Kiểm duyệt hội thoại & Khiếu nại** (`AdminChatViewerModal.tsx`, `DisputesTab.tsx`, `ReportsTab.tsx`, `AuditLogTab.tsx`):
  - Admin có thể xem lại hội thoại của các đơn hàng đang khiếu nại (`DISPUTED`) hoặc các hội thoại bị báo cáo vi phạm; mọi lượt xem và xử lý đều được ghi nhận trong nhật ký quản trị (`VIEW_DISPUTE_CHAT`, `VIEW_REPORTED_CHAT`, `RESOLVE_CHAT_REPORT`).

## [2.0.7]

### Hệ thống đánh giá xác thực sau giao dịch (Verified Reviews)
- **CSDL & Bảo mật** (`supabase/migrations/017_v207_verified_reviews.sql`):
  - Bảng `order_reviews` gắn chặt với `orders` đã hoàn tất (`COMPLETED` hoặc `PAID_OUT`); mỗi bên gửi tối đa 1 đánh giá cho mỗi đơn và được chỉnh sửa trong vòng 7 ngày.
  - Tự động kiểm duyệt nội dung chống dẫn dụ ngoài sàn (`listing_text_violation`) cho nhận xét và phản hồi; lưu nhật ký quản trị khi Admin ẩn/hiện đánh giá (`HIDE_REVIEW` / `SHOW_REVIEW`).
  - Đồng bộ tự động điểm uy tín (`seller_rating_avg`, `seller_rating_count`) trên `profiles` thông qua trigger `SECURITY DEFINER`.
- **Trải nghiệm đánh giá & Phản hồi** (`StarRating.tsx`, `OrderReviewSection.tsx`, `OrderDetail.tsx`, `Orders.tsx`):
  - Người mua và người bán chấm 1–5 sao, chọn thẻ nhận xét nhanh và viết đánh giá chi tiết ngay trong chi tiết đơn hàng hoàn tất; gắn nhãn `Chờ đánh giá` trên trang Danh sách đơn.
  - Người được đánh giá có thể gửi và chỉnh sửa phản hồi trong vòng 7 ngày.
- **Hiển thị uy tín công khai & Kiểm duyệt** (`SellerProfile.tsx`, `ListingDetail.tsx`, `Home.tsx`, `ReviewsTab.tsx`, `AdminDashboard.tsx`):
  - Hiển thị điểm sao uy tín trên thẻ sản phẩm ở trang chủ, trang chi tiết sản phẩm và phần đầu hồ sơ `/u/:id`.
  - Bổ sung tab **Đánh giá** trên `/u/:id` (thống kê 5–1 sao, lọc theo vai trò người mua/người bán) và tab **Đánh giá** trong trang Quản trị để ẩn/hiện các đánh giá vi phạm quy định.

## [2.0.6]

### Tính năng cộng đồng & Tối ưu hiệu năng
- **Trang hồ sơ công khai người bán (`/u/:id`)** (`supabase/migrations/016_v206_seller_profile_saved_and_reports.sql`, `SellerProfile.tsx`):
  - Hiển thị thông tin công khai của người bán (huy hiệu Mod, trạng thái đối chiếu FB & NH, số đơn đã bán, liên kết Facebook), danh sách sản phẩm đang mở bán và các sản phẩm đã bán gần đây mà không lộ dữ liệu nhạy cảm.
  - Gắn liên kết trực tiếp từ trang chi tiết sản phẩm (`ListingDetail.tsx`) và menu tài khoản (`Navbar.tsx`).
- **Lưu tin yêu thích (`/saved`) & cảnh báo giảm giá Realtime** (`SavedListingsContext.tsx`, `SavedListings.tsx`):
  - Cho phép lưu nhanh tin đăng ngay trên trang chủ (`Home.tsx`), trang người bán (`SellerProfile.tsx`) và trang chi tiết sản phẩm.
  - Tự động phát hiện giảm giá khi người bán cập nhật giá tin đang lưu và gửi thông báo Toast theo thời gian thực.
- **Báo cáo tin đăng vi phạm & Tab Báo cáo quản trị** (`ReportListingModal.tsx`, `ReportsTab.tsx`):
  - Cho phép thành viên báo cáo tin có dấu hiệu giả mạo, lừa đảo, dẫn dụ ngoài sàn hoặc đã bán nhưng quên gỡ (giới hạn tần suất và chống báo cáo trùng).
  - Thêm tab **Báo cáo** trong trang quản trị (`AdminDashboard.tsx`) cho phép Admin mở hồ sơ người bán, gỡ/xóa tin hoặc đánh dấu xử lý kèm ghi chú nhật ký.
- **Tách mã nguồn theo route (`React.lazy`)**: Tách `AdminDashboard` và các trang ít dùng ra khỏi bundle chính (`App.tsx`, `ListingDetail.tsx`) để người dùng phổ thông tải trang chủ và trang sản phẩm nhanh hơn.

## [2.0.5]

### Quản trị & Kiểm duyệt
- **Xem hồ sơ chi tiết thành viên** (`supabase/migrations/015_admin_member_inspector_and_listing_moderation.sql`, `MemberDetailModal.tsx`):
  - Tìm kiếm & lọc thành viên theo tên (có/không dấu), email, SĐT, Facebook, số tài khoản ngân hàng, UUID hoặc theo nhóm (`Mod`, `Có cảnh báo`, `Đã khóa`, `Thiếu hồ sơ bán`, `Có tin bán`).
  - Xem đầy đủ hồ sơ kiểm duyệt: thông tin liên hệ, danh sách tài khoản ngân hàng, thiết bị đã ghi nhận, **cảnh báo các tài khoản khác dùng chung thiết bị**, lịch sử tin đăng, lịch sử đơn hàng, lịch sử cảnh báo và nhật ký quản trị.
  - Ghi chú nội bộ riêng cho từng thành viên (`admin_member_notes`) và hỗ trợ cập nhật Facebook/SĐT khi hồ sơ đang bị khóa định danh (`admin_update_member_identity`).
  - Tích hợp nút mở nhanh hồ sơ ngay tại các tab **Duyệt tin**, **Khiếu nại**, **Quản lý tin**, **Thành viên**, **Cảnh báo & Khóa**, **Nhật ký** và trang chi tiết sản phẩm.
- **Gỡ, khôi phục và xóa vĩnh viễn bài viết đã duyệt** (`ListingModerationModal.tsx`, `ListingsTab.tsx`, `ListingDetail.tsx`):
  - Cho phép Admin gỡ tin sang trạng thái `removed` (hoặc khôi phục về `hidden`), hoặc xóa vĩnh viễn cả các tin đã duyệt (chưa giữ chỗ/chưa bán), bắt buộc nhập lý do và lưu vết vào nhật ký.
  - Tùy chọn gửi kèm +1 cảnh báo vi phạm cho người bán khi gỡ/xóa tin; hiển thị lý do gỡ tin cho người bán ở `/my-listings` và thông báo Realtime.
- **Tab Nhật ký quản trị (`AuditLogTab.tsx`)**: Tra cứu toàn bộ lịch sử thao tác quản trị theo nhóm hành động và từ khóa.
- **Tối ưu `.github/dependabot.yml`**: Bỏ qua nâng cấp major gây xung đột cho các gói nền tảng (`react`, `react-dom`, `vite`, `@vitejs/plugin-react`, `tailwindcss`) và gộp bản vá nhỏ theo tuần.

## [2.0.4]

### Mã nguồn mở & Tài liệu
- Phát hành chính thức mã nguồn mở theo giấy phép **GNU AGPL-3.0**.
- Bổ sung [LICENSE](./LICENSE), viết lại [README.md](./README.md), thêm [CHANGELOG.md](./CHANGELOG.md), [SECURITY.md](./SECURITY.md), [CONTRIBUTING.md](./CONTRIBUTING.md), [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).
- Bổ sung cấu hình GitHub trong `.github/` (CI lint/build, mẫu báo lỗi, mẫu đề xuất tính năng, mẫu Pull Request, Dependabot).
- Thêm liên kết mã nguồn AGPL-3.0 ở chân trang (`src/components/Layout.tsx`) để người dùng truy cập qua mạng luôn tìm thấy mã nguồn tương ứng.
- Cập nhật metadata gói và nâng cấp `react-router-dom` lên `^7.18.7`.

### Bảo mật (tổng hợp bản vá hoàn thiện từ 2.0.3 lên 2.0.4)
- **Cơ sở dữ liệu & RLS (`supabase/migrations/014_security_hardening.sql`)**:
  - Tách thông tin tài khoản ngân hàng nhận hoàn tiền của người mua sang bảng riêng `public.order_refund_accounts`, chỉ người mua của đơn và Admin mới có quyền đọc.
  - Siết các hàm trigger `SECURITY DEFINER` (`is_entity_blacklisted`, `listing_seller_missing`, `identity_locked`, `is_user_banned`, `is_mod_user`) bằng kiểm tra `pg_trigger_depth()` và thu hồi quyền thực thi từ `anon`.
  - Siết RPC `check_device_banned` / `register_device_and_check_ban`, kiểm tra định dạng URL ảnh Cloudinary (`listings.images`, `verification_image_url`) và `profiles.avatar_url`.
  - Chặn tài khoản đang bị khóa thực hiện mọi thao tác ghi trên các bảng giao dịch và đánh giá.
  - Mở rộng bộ lọc chặn dẫn dụ ngoài sàn cho trường `brand`, chặn tự động/người dùng hủy đơn đang ở trạng thái thanh toán thiếu tiền (`UNDERPAID`), bổ sung cập nhật `refund_requested_at` trong `admin_resolve_dispute`, và thu hồi quyền `UPDATE` trực tiếp trên `platform_settings`.
- **Frontend, Edge Functions & HTTP Headers**:
  - Tách script khởi tạo giao diện sáng/tối ra tệp `public/theme-init.js` để loại bỏ inline script trong `index.html`.
  - Bổ sung `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy` và `Permissions-Policy` trong `vercel.json`.
  - Siết xác thực đầu vào UUID, chuyển hướng an toàn, lọc hostname Cloudinary trên `api/og-listing.ts`, `src/lib/url.ts`, `src/lib/auth.ts`, `src/lib/cloudinary.ts`, `src/lib/fingerprint.ts`.
  - Tăng cường xác thực webhook `sepay-webhook` (kiểm tra kích thước payload, giá trị giao dịch, tùy chọn `SEPAY_ALLOWED_ACCOUNTS`) và làm sạch header/HTML trên `send-order-email`.
- **Ngôn ngữ giao diện**: Tinh gọn toàn bộ thông báo và nhãn giao diện sang tiếng Việt đơn giản, dễ hiểu.

## [2.0.3]

- Bổ sung trang công khai sổ minh bạch dòng tiền `/transparency` (`supabase/migrations/013_v203_public_transparency_ledger.sql`).
- Bổ sung API Open Graph động cho từng tin đăng (`/api/og-listing.ts`) và bộ nhận diện thương hiệu mới (`public/logo.png`, `public/favicon.svg`, `public/og-preview.png`).

## [2.0.0]

- Chuyển đổi hoàn toàn sang mô hình cộng đồng **0% phí**, phi lợi nhuận (`supabase/migrations/012_v2_community_zero_fee_and_search.sql`).
- Bổ sung trang ủng hộ tự nguyện duy trì vận hành (`/support`).
- Hỗ trợ tìm kiếm sản phẩm tiếng Việt không dấu (`unaccent`).

## [1.9.5]

- Bổ sung hạn gửi hàng 48 giờ tính từ khi nhận tiền, cho phép người mua hủy đơn hoàn tiền khi quá hạn và quy trình Admin rà soát đơn quá hạn 14 ngày (`supabase/migrations/011_refund_and_overdue_delivery.sql`).
- Bổ sung tab **Hoàn tiền** trong trang quản trị kèm mã VietQR hoàn tiền tự động.

## [1.9.3] - [1.9.4]

- Đồng nhất hệ màu trung tính `neutral-*`, góc bo gọn, kết hợp font `Inter` và `JetBrains Mono`.
- Bổ sung Skeleton Loaders, Breadcrumb, tiêu đề trang động và thanh đặt mua cố định trên thiết bị di động.
- Sửa lỗi hiển thị cắt chữ ở thành phần `BuyerProtectionSteps`.

## [1.9.0]

- Ra mắt hệ thống 3 cảnh báo tự động khóa tài khoản vĩnh viễn và danh sách đen thông tin định danh (`supabase/migrations/009_ban_and_fingerprinting.sql`).
- Tích hợp nhận diện thiết bị (`@fingerprintjs/fingerprintjs`) và màn hình khóa tài khoản vi phạm (`BannedScreen`).

## [1.8.0]

- Bổ sung trang Điều khoản sử dụng (`/terms`), chế độ Dark Mode toàn hệ thống, thông báo trình duyệt thời gian thực và gửi email tự động qua Gmail SMTP (`supabase/migrations/008_email_notifications.sql`).

## [1.7.0]

- Áp dụng quy trình kiểm duyệt chống lừa đảo: bắt buộc hồ sơ người bán, ảnh xác thực viết tay, tiền kiểm bài đăng, bộ lọc chặn giao dịch ngoài sàn đồng bộ frontend/DB và tự động khóa thông tin định danh khi có tin/đơn mở (`supabase/migrations/007_bulletproof_moderation.sql`).
