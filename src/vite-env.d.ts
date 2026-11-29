/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY: string;
  readonly VITE_CLOUDINARY_CLOUD_NAME: string;
  readonly VITE_CLOUDINARY_UPLOAD_PRESET: string;
  readonly VITE_ESCROW_ACCOUNT_NAME?: string;
  readonly VITE_VAPID_PUBLIC_KEY?: string;
  readonly VITE_SUPPORT_BANK_BIN?: string;
  readonly VITE_SUPPORT_BANK_NAME?: string;
  readonly VITE_SUPPORT_ACCOUNT_NO?: string;
  readonly VITE_SUPPORT_ACCOUNT_NAME?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
