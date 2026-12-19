// =====================================================================
// PENGATURAN SUPABASE  (WAJIB DIISI)
// Ambil dari Supabase > Project Settings > API Keys / Data API
// =====================================================================
const APP_CONFIG = {
  // Contoh: "https://abcdefghijkl.supabase.co"
  SUPABASE_URL: "https://iljtnorkxbyjdolelapd.supabase.co",

  // "anon public" key (eyJ...) atau "publishable" key (sb_publishable_...)
  // Kunci ini memang boleh terlihat publik. JANGAN isi dengan service_role / secret key!
  SUPABASE_ANON_KEY: "sb_publishable_x09OVlq_2Hut72a9kki77A_pFZ7NEAP",

  // Akhiran email akun user. Username "budi" akan menjadi "budi@fdp-ut.vercel.app"
  // Harus SAMA dengan EMAIL_DOMAIN di Environment Variables Vercel.
  EMAIL_DOMAIN: "fdp-ut.vercel.app"
};
