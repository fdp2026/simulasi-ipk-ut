// =====================================================================
// API ADMIN: membuat akun, ganti password, hapus akun
// Berjalan di server Vercel (bukan di browser), memakai SERVICE ROLE KEY
// yang disimpan di Vercel > Settings > Environment Variables:
//   SUPABASE_URL               = https://xxxx.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY  = service_role key (eyJ...) atau secret key (sb_secret_...)
//   EMAIL_DOMAIN               = fdp-ut.vercel.app  (sama dengan js/config.js)
// =====================================================================

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Gunakan metode POST" });

  const URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const DOMAIN = process.env.EMAIL_DOMAIN || "fdp-ut.vercel.app";
  if (!URL || !KEY) {
    return res.status(500).json({ error: "Server belum diatur: isi SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY di Environment Variables Vercel, lalu Redeploy." });
  }

  // Header untuk akses sebagai server (service role)
  const headerServer = { apikey: KEY, "Content-Type": "application/json" };
  if (KEY.startsWith("eyJ")) headerServer.Authorization = "Bearer " + KEY;

  const panggil = async (path, opsi = {}) => {
    const r = await fetch(URL + path, { ...opsi, headers: { ...headerServer, ...(opsi.headers || {}) } });
    const teks = await r.text();
    let data = null;
    try { data = teks ? JSON.parse(teks) : null; } catch (e) { data = { message: teks }; }
    return { ok: r.ok, status: r.status, data };
  };

  try {
    // 1. Pastikan yang memanggil sudah login DAN berperan admin
    const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (!token) return res.status(401).json({ error: "Silakan login ulang." });

    const me = await fetch(URL + "/auth/v1/user", { headers: { apikey: KEY, Authorization: "Bearer " + token } });
    if (!me.ok) return res.status(401).json({ error: "Sesi login habis. Silakan login ulang." });
    const user = await me.json();

    const prof = await panggil(`/rest/v1/profiles?id=eq.${user.id}&select=role`);
    if (!prof.ok) {
      const m = (prof.data && (prof.data.message || prof.data.msg)) || ("status " + prof.status);
      return res.status(500).json({ error: "Server gagal membaca profil di database: " + m });
    }
    if (!prof.data || !prof.data[0] || prof.data[0].role !== "admin") {
      return res.status(403).json({ error: "Hanya admin yang boleh melakukan ini." });
    }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const pesanError = (r, awal) => {
      const m = (r.data && (r.data.msg || r.data.message || r.data.error_description || r.data.error)) || "";
      if (/already been registered|already exists/i.test(m)) return "Username sudah dipakai.";
      return `${awal}: ${m || "status " + r.status}`;
    };

    // 2. Jalankan perintah
    if (body.action === "create") {
      const username = String(body.username || "").trim().toLowerCase();
      const password = String(body.password || "");
      const nama = String(body.nama || "").trim() || username;
      const role = body.role === "admin" ? "admin" : "user";
      if (!/^[a-z0-9._-]{3,30}$/.test(username)) {
        return res.status(400).json({ error: "Username 3-30 karakter: huruf kecil, angka, titik, strip, atau garis bawah." });
      }
      if (password.length < 6) return res.status(400).json({ error: "Password minimal 6 karakter." });

      const buat = await panggil("/auth/v1/admin/users", {
        method: "POST",
        body: JSON.stringify({
          email: `${username}@${DOMAIN}`,
          password,
          email_confirm: true,
          user_metadata: { username, nama }
        })
      });
      if (!buat.ok) return res.status(400).json({ error: pesanError(buat, "Gagal membuat akun") });

      if (role === "admin") {
        await panggil(`/rest/v1/profiles?id=eq.${buat.data.id}`, {
          method: "PATCH",
          body: JSON.stringify({ role: "admin" })
        });
      }
      return res.status(200).json({ ok: true, id: buat.data.id });
    }

    if (body.action === "password") {
      const password = String(body.password || "");
      if (password.length < 6) return res.status(400).json({ error: "Password minimal 6 karakter." });
      const r = await panggil(`/auth/v1/admin/users/${encodeURIComponent(body.user_id)}`, {
        method: "PUT",
        body: JSON.stringify({ password })
      });
      if (!r.ok) return res.status(400).json({ error: pesanError(r, "Gagal mengganti password") });
      return res.status(200).json({ ok: true });
    }

    if (body.action === "delete") {
      if (body.user_id === user.id) return res.status(400).json({ error: "Tidak bisa menghapus akun sendiri." });
      const r = await panggil(`/auth/v1/admin/users/${encodeURIComponent(body.user_id)}`, { method: "DELETE" });
      if (!r.ok) return res.status(400).json({ error: pesanError(r, "Gagal menghapus akun") });
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: "Perintah tidak dikenal." });
  } catch (err) {
    return res.status(500).json({ error: "Terjadi kesalahan server: " + err.message });
  }
};
