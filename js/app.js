// =====================================================================
// FUNGSI BERSAMA untuk halaman Ujian dan Admin
// =====================================================================

const OPSI_PERNYATAAN = {
  A: "JIKA 1) DAN 2) BENAR",
  B: "JIKA 1) DAN 3) BENAR",
  C: "JIKA 2) DAN 3) BENAR",
  D: "JIKA 1), 2), DAN 3) SEMUANYA BENAR"
};

function configSiap() {
  return typeof APP_CONFIG !== "undefined" &&
    /^https:\/\//.test(APP_CONFIG.SUPABASE_URL) &&
    !/^ISI_/.test(APP_CONFIG.SUPABASE_ANON_KEY);
}

// Koneksi ke Supabase
const sb = configSiap()
  ? supabase.createClient(APP_CONFIG.SUPABASE_URL, APP_CONFIG.SUPABASE_ANON_KEY)
  : null;

// Username -> email (boleh juga langsung mengetik email lengkap)
function keEmail(username) {
  const u = username.trim().toLowerCase();
  return u.includes("@") ? u : `${u}@${APP_CONFIG.EMAIL_DOMAIN}`;
}

async function masuk(username, password) {
  const { error } = await sb.auth.signInWithPassword({ email: keEmail(username), password });
  if (error) {
    if (/invalid login/i.test(error.message)) throw new Error("Username atau password salah.");
    throw new Error(error.message);
  }
}

async function keluar() {
  await sb.auth.signOut();
  location.reload();
}

// Ambil profil user yang sedang login (null jika belum login)
async function profilSaya() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return null;
  const { data, error } = await sb.from("profiles").select("*").eq("id", session.user.id).single();
  if (error) return { id: session.user.id, username: session.user.email, role: "user" };
  return data;
}

function esc(teks) {
  return String(teks ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function $(id) { return document.getElementById(id); }

// Membuat ID unik (UUID) untuk soal baru
function buatId() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function tampilkanPesan(el, teks, jenis = "error") {
  el.className = "pesan " + jenis;
  el.textContent = teks;
  el.style.display = teks ? "block" : "none";
}

// Tampilan isi soal (dipakai di halaman ujian & pratinjau admin)
function htmlIsiSoal(q) {
  let html = `<div class="teks-soal">${esc(q.soal)}</div>`;
  if (q.gambar_url) html += `<img class="gambar-soal" src="${esc(q.gambar_url)}" alt="Gambar soal">`;
  if (q.tipe === "pernyataan") {
    const p = Array.isArray(q.pernyataan) ? q.pernyataan : [];
    html += `<ol class="daftar-pernyataan">${p.map(x => `<li>${esc(x)}</li>`).join("")}</ol>`;
    html += `<div class="pilihlah"><b>PILIHLAH!</b>`;
    for (const k of Object.keys(OPSI_PERNYATAAN)) html += `<div>${k}. ${OPSI_PERNYATAAN[k]}</div>`;
    html += `</div>`;
  }
  return html;
}

// Pilihan jawaban sebuah soal: { A: "teks", ... }
function opsiSoal(q) {
  if (q.tipe === "pernyataan") return OPSI_PERNYATAAN;
  const o = q.opsi || {};
  const hasil = {};
  for (const k of ["A", "B", "C", "D", "E"]) if (o[k]) hasil[k] = o[k];
  return hasil;
}

function tanggal(t) {
  if (!t) return "-";
  return new Date(t).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}

// Pesan jika config.js belum diisi
function cekConfig(wadah) {
  if (configSiap()) return true;
  wadah.innerHTML = `<div class="card">
    <h2>Pengaturan belum lengkap</h2>
    <p>Isi <b>SUPABASE_URL</b> dan <b>SUPABASE_ANON_KEY</b> di file <code>js/config.js</code>,
    lalu upload ulang ke GitHub.</p></div>`;
  return false;
}
