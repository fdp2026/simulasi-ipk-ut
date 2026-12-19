// =====================================================================
// PEMBACA PDF BANK SOAL
// Format yang dikenali:
//   12. Teks soal....     atau   Soal 12  (teks soal di baris berikutnya)
//   A. pilihan A          (pilihan ganda biasa, A sampai E)
//   1) pernyataan 1       (soal 3 pernyataan)
//   Jawaban: B            atau  Jawaban: D (semua benar)
//                         atau  Jawaban: A (Pernyataan 1 dan 2 Benar)
//                         atau  Jawaban: Pernyataan benar: 1, 2, dan 3
//                         atau  jawaban : B   /   Kunci: B
// =====================================================================
(function (global) {

  // ---- 1. Ambil baris-baris teks dari PDF (pakai pdf.js) ----
  async function extractLines(pdf) {
    const lines = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      const rows = [];
      for (const item of content.items) {
        if (!item.str || !item.str.trim()) continue;
        const x = item.transform[4];
        const y = item.transform[5];
        let row = rows.find(r => Math.abs(r.y - y) < 3);
        if (!row) { row = { y, items: [] }; rows.push(row); }
        row.items.push({ x, str: item.str, w: item.width || 0 });
      }
      rows.sort((a, b) => b.y - a.y); // dari atas ke bawah
      for (const row of rows) {
        row.items.sort((a, b) => a.x - b.x);
        let text = "", lastEnd = null;
        for (const it of row.items) {
          if (lastEnd !== null && it.x - lastEnd > 1.5 && !text.endsWith(" ") && !it.str.startsWith(" ")) {
            text += " ";
          }
          text += it.str;
          lastEnd = it.x + it.w;
        }
        lines.push({ text: text.replace(/\s+/g, " ").trim(), page: p, y: row.y });
      }
    }
    return lines; // [{ text, page, y }]
  }

  const teksBaris = (raw) => (typeof raw === "string" ? raw : raw.text).trim();

  // ---- 1b. Cari GAMBAR dan TABEL di setiap halaman (posisi saja, belum digambar) ----
  // Hasil: [{ jenis: 'gambar' | 'tabel', page, x1, y1, x2, y2 }]  (koordinat PDF, y ke atas)
  async function extractVisuals(pdf, lib) {
    const OPS = lib.OPS;
    const kali = (m, n) => [
      m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
      m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
      m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]
    ];
    const titik = (m, x, y) => [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];
    const kotak = (m, x1, y1, x2, y2) => {
      const p = [titik(m, x1, y1), titik(m, x2, y1), titik(m, x1, y2), titik(m, x2, y2)];
      return { x1: Math.min(...p.map(q => q[0])), y1: Math.min(...p.map(q => q[1])),
               x2: Math.max(...p.map(q => q[0])), y2: Math.max(...p.map(q => q[1])) };
    };
    const opsGambar = [OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintJpegXObject].filter(Boolean);

    const semua = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const [vx1, vy1, vx2, vy2] = page.view;
      const luasHalaman = (vx2 - vx1) * (vy2 - vy1);
      const list = await page.getOperatorList();
      let ctm = [1, 0, 0, 1, 0, 0];
      const tumpukan = [];
      const gambar = [], garis = [];

      for (let i = 0; i < list.fnArray.length; i++) {
        const fn = list.fnArray[i], args = list.argsArray[i];
        if (fn === OPS.save) tumpukan.push(ctm);
        else if (fn === OPS.restore) ctm = tumpukan.pop() || [1, 0, 0, 1, 0, 0];
        else if (fn === OPS.transform) ctm = kali(args, ctm);
        else if (fn === OPS.paintFormXObjectBegin) { tumpukan.push(ctm); if (args && args[0]) ctm = kali(args[0], ctm); }
        else if (fn === OPS.paintFormXObjectEnd) ctm = tumpukan.pop() || [1, 0, 0, 1, 0, 0];
        else if (opsGambar.includes(fn)) {
          const b = kotak(ctm, 0, 0, 1, 1);
          const w = b.x2 - b.x1, h = b.y2 - b.y1;
          // abaikan ikon kecil dan gambar satu halaman penuh (hasil scan)
          if (w >= 30 && h >= 20 && w * h < luasHalaman * 0.7) gambar.push({ jenis: "gambar", page: p, ...b });
        } else if (fn === OPS.constructPath && args && args[0] && args[1]) {
          // Uraikan setiap segmen garis / kotak tipis (garis tabel)
          const ops = args[0], k = args[1];
          let j = 0, cx = 0, cy = 0;
          const cek = (x1, y1, x2, y2) => {
            const b = kotak(ctm, Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2));
            const w = b.x2 - b.x1, h = b.y2 - b.y1;
            if (h <= 2.5 && w >= 15) garis.push({ ...b, arah: "h" });       // garis mendatar
            else if (w <= 2.5 && h >= 8) garis.push({ ...b, arah: "v" });   // garis tegak
          };
          for (const op of ops) {
            if (op === OPS.moveTo) { cx = k[j++]; cy = k[j++]; }
            else if (op === OPS.lineTo) { const x = k[j++], y = k[j++]; cek(cx, cy, x, y); cx = x; cy = y; }
            else if (op === OPS.rectangle) { const x = k[j++], y = k[j++], w = k[j++], h = k[j++]; cek(x, y, x + w, y + h); cx = x; cy = y; }
            else if (op === OPS.curveTo) { j += 4; cx = k[j++]; cy = k[j++]; }
            else if (op === OPS.curveTo2 || op === OPS.curveTo3) { j += 2; cx = k[j++]; cy = k[j++]; }
          }
        }
      }

      // Kelompokkan garis yang saling berdekatan menjadi tabel
      const grup = [];
      for (const g of garis) {
        const dekat = grup.filter(k => g.x1 <= k.x2 + 3 && g.x2 >= k.x1 - 3 && g.y1 <= k.y2 + 3 && g.y2 >= k.y1 - 3);
        const baru = { x1: g.x1, y1: g.y1, x2: g.x2, y2: g.y2, h: g.arah === "h" ? 1 : 0, v: g.arah === "v" ? 1 : 0 };
        for (const k of dekat) {
          baru.x1 = Math.min(baru.x1, k.x1); baru.y1 = Math.min(baru.y1, k.y1);
          baru.x2 = Math.max(baru.x2, k.x2); baru.y2 = Math.max(baru.y2, k.y2);
          baru.h += k.h; baru.v += k.v;
          grup.splice(grup.indexOf(k), 1);
        }
        grup.push(baru);
      }
      const tabel = grup.filter(k => k.h >= 3 && k.v >= 2 && (k.y2 - k.y1) >= 20)
        .map(k => ({ jenis: "tabel", page: p, x1: k.x1, y1: k.y1, x2: k.x2, y2: k.y2 }));

      semua.push(...gambar, ...tabel);
    }

    // abaikan logo/kop yang muncul di posisi sama pada banyak halaman
    const kunci = v => [v.jenis, Math.round(v.x1), Math.round(v.y1), Math.round(v.x2), Math.round(v.y2)].join(",");
    const hitung = {};
    semua.forEach(v => { hitung[kunci(v)] = (hitung[kunci(v)] || 0) + 1; });
    return semua.filter(v => pdf.numPages < 3 || hitung[kunci(v)] < 3);
  }

  // Tandai baris teks yang berada di dalam tabel (agar tidak ikut jadi teks soal yang berantakan)
  function tandaiBarisTabel(lines, visuals) {
    const tabel = visuals.filter(v => v.jenis === "tabel");
    for (const ln of lines) {
      if (typeof ln === "string") continue;
      ln.dalamTabel = tabel.some(t => t.page === ln.page && ln.y > t.y1 + 1 && ln.y < t.y2 - 1);
    }
  }

  // Pasangkan gambar/tabel ke soal berdasarkan posisinya (gambar milik soal yang dimulai di atasnya)
  function pasangVisual(soalList, visuals) {
    const urut = (page, y) => page * 100000 - y; // makin kecil = makin atas
    const awal = soalList.filter(s => s.pos).map(s => ({ s, k: urut(s.pos.page, s.pos.y) })).sort((a, b) => a.k - b.k);
    soalList.forEach(s => { s.visual = null; });
    for (const v of visuals) {
      const kTengah = urut(v.page, (v.y1 + v.y2) / 2);
      let pemilik = null;
      for (const a of awal) { if (a.k <= kTengah) pemilik = a.s; else break; }
      if (!pemilik) continue;
      const lama = pemilik.visual;
      if (!lama) pemilik.visual = { ...v };
      else if (lama.page === v.page) {
        // beberapa gambar di halaman yang sama: gabungkan jadi satu area
        lama.x1 = Math.min(lama.x1, v.x1); lama.y1 = Math.min(lama.y1, v.y1);
        lama.x2 = Math.max(lama.x2, v.x2); lama.y2 = Math.max(lama.y2, v.y2);
        if (v.jenis === "tabel") lama.jenis = "tabel";
      }
    }
    soalList.forEach(s => { if (s.visual) s.masalah = cekMasalah(s); });
  }

  // Potong area gambar/tabel dari halaman PDF menjadi file PNG (hanya di browser)
  async function potongVisual(pdf, visual, skala = 2) {
    const page = await pdf.getPage(visual.page);
    const viewport = page.getViewport({ scale: skala });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
    const [ax, ay] = viewport.convertToViewportPoint(visual.x1, visual.y2);
    const [bx, by] = viewport.convertToViewportPoint(visual.x2, visual.y1);
    const pad = 3;
    const x = Math.max(0, Math.floor(Math.min(ax, bx)) - pad), y = Math.max(0, Math.floor(Math.min(ay, by)) - pad);
    const w = Math.min(canvas.width - x, Math.ceil(Math.abs(bx - ax)) + pad * 2);
    const h = Math.min(canvas.height - y, Math.ceil(Math.abs(by - ay)) + pad * 2);
    const hasil = document.createElement("canvas");
    hasil.width = w; hasil.height = h;
    const ctx = hasil.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(canvas, x, y, w, h, 0, 0, w, h);
    return new Promise(r => hasil.toBlob(r, "image/png"));
  }

  // ---- 2. Ubah tulisan "Jawaban: ..." menjadi huruf A-E ----
  function parseJawaban(teks, tipe) {
    const t = teks.trim();
    const huruf = t.match(/^\(?([A-Ea-e])\)?(?![A-Za-z])/);
    if (huruf) return huruf[1].toUpperCase();

    const k = t.toLowerCase().replace(/\s+/g, " ");
    if (/semua(nya)? benar|1\s*,\s*2\s*,?\s*(dan|&)\s*3|1\)?\s*,\s*2\)?\s*,?\s*dan\s*3/.test(k)) return "D";
    if (/1\)?\s*(dan|&|,)\s*2\)?(?!\s*,?\s*(dan\s*)?3)/.test(k)) return "A";
    if (/1\)?\s*(dan|&|,)\s*3\)?/.test(k)) return "B";
    if (/2\)?\s*(dan|&|,)\s*3\)?/.test(k)) return "C";
    return "";
  }

  // ---- 3. Kenali baris nomor soal ----
  // "12. teks"  |  "Soal 12"  |  "Soal 12. teks"  |  "No. 12"  |  "Nomor 12:"
  function cocokNomor(line) {
    let m = line.match(/^(?:soal|nomor|no\.?)\s*(\d{1,4})\s*[.:)\-]?\s*(.*)$/i);
    if (m) return { no: parseInt(m[1], 10), sisa: m[2] };
    m = line.match(/^(\d{1,4})\s*\.\s*(.*)$/);   // pakai titik; "1)" adalah pernyataan
    if (m) return { no: parseInt(m[1], 10), sisa: m[2] };
    return null;
  }

  // ---- 4. Baca baris menjadi daftar soal ----
  function parseSoal(lines) {
    const soalList = [];
    let header = "";
    let cur = null;       // soal yang sedang dibaca
    let bagian = null;    // { jenis: 'soal' | 'opsi' | 'pernyataan', kunci }
    let lastNo = 0;

    const tambah = (teks) => {
      if (!cur || !bagian) return;
      if (bagian.jenis === "soal") cur.soal += (cur.soal ? " " : "") + teks;
      else if (bagian.jenis === "opsi") cur.opsi[bagian.kunci] += " " + teks;
      else if (bagian.jenis === "pernyataan") cur.pernyataan[bagian.kunci] += " " + teks;
    };

    const selesai = () => {
      if (!cur) return;
      // Soal 3 pernyataan kadang ikut menulis "PILIHLAH! A. JIKA 1) DAN 2) BENAR ..."
      const opsiJika = Object.values(cur.opsi).some(o => /jika\s*1\)?/i.test(o));
      if (cur.pernyataan.filter(Boolean).length >= 2 && (Object.keys(cur.opsi).length === 0 || opsiJika)) {
        cur.tipe = "pernyataan";
        cur.opsi = {};
      } else {
        cur.tipe = "pg";
        // pernyataan yang muncul di soal biasa digabung ke teks soal
        if (cur.pernyataan.filter(Boolean).length) {
          cur.soal += "\n" + cur.pernyataan.map((p, i) => p ? `${i + 1}) ${p.trim()}` : "").filter(Boolean).join("\n");
          cur.pernyataan = [];
        }
      }
      cur.soal = cur.soal.replace(/\s*PILIHLAH!?\s*$/i, "").trim();
      cur.pernyataan = cur.pernyataan.filter(Boolean).map(p => p.trim());
      for (const k in cur.opsi) cur.opsi[k] = cur.opsi[k].replace(/\s+/g, " ").trim();
      if (!cur.jawaban && cur.jawabanTeks) cur.jawaban = parseJawaban(cur.jawabanTeks, cur.tipe);
      cur.masalah = cekMasalah(cur);
      soalList.push(cur);
      cur = null;
      bagian = null;
    };

    for (let raw of lines) {
      const line = teksBaris(raw);
      if (!line) continue;
      if (/^halaman\s+\d+$/i.test(line)) continue;
      if (/^PILIHLAH!?$/i.test(line)) { bagian = null; continue; }

      // judul mata kuliah di awal (sebelum soal nomor 1)
      if (!cur && soalList.length === 0 && !cocokNomor(line)) {
        if (!header) header = line;
        continue;
      }

      // Nomor soal baru
      const mNo = cocokNomor(line);
      if (mNo) {
        const no = mNo.no;
        // soal baru jika: belum ada soal, nomornya berurutan, atau soal sebelumnya sudah punya jawaban
        if (cur === null || no === lastNo + 1 || (cur.jawabanTeks && no > lastNo)) {
          selesai();
          cur = { no, soal: mNo.sisa, opsi: {}, pernyataan: [], jawaban: "", jawabanTeks: "", tipe: "pg",
                  pos: typeof raw === "string" ? null : { page: raw.page, y: raw.y } };
          bagian = { jenis: "soal" };
          lastNo = no;
          continue;
        }
      }
      if (!cur) continue;

      // Kunci jawaban
      const mJwb = line.match(/^(?:kunci(?:\s*jawaban)?|jawab(?:an)?(?:\s*benar)?)\s*[:=]\s*(.*)$/i);
      if (mJwb) {
        cur.jawabanTeks = mJwb[1];
        cur.jawaban = parseJawaban(mJwb[1]);
        bagian = null;
        continue;
      }

      // Pernyataan: "1) ...."
      const mPer = line.match(/^([1-3])\s*\)\s*(.*)$/);
      if (mPer && !cur.jawabanTeks) {
        cur.pernyataan[parseInt(mPer[1], 10) - 1] = mPer[2];
        bagian = { jenis: "pernyataan", kunci: parseInt(mPer[1], 10) - 1 };
        continue;
      }

      // Pilihan jawaban: "A. ...."
      const mOpsi = line.match(/^([A-Ea-e])\s*[.)]\s+(.*)$/) || line.match(/^([A-E])\s*[.)]\s*(.*)$/);
      if (mOpsi && !cur.jawabanTeks) {
        const kunci = mOpsi[1].toUpperCase();
        const urutanBenar = "ABCDE".indexOf(kunci) === Object.keys(cur.opsi).length;
        if (urutanBenar) {
          cur.opsi[kunci] = mOpsi[2];
          bagian = { jenis: "opsi", kunci };
          continue;
        }
      }

      // teks di dalam tabel tidak dimasukkan (tabelnya ikut sebagai gambar)
      if (raw.dalamTabel) { cur.adaTabel = true; continue; }
      tambah(line);
    }
    selesai();
    return { header, soal: soalList };
  }

  // ---- 5. Tandai soal yang perlu dicek admin ----
  function cekMasalah(s) {
    const m = [];
    if (!s.soal) m.push("Teks soal kosong");
    if (!s.jawaban) m.push("Kunci jawaban tidak terbaca");
    if (s.tipe === "pg") {
      const n = Object.keys(s.opsi).length;
      if (n < 2) m.push("Pilihan jawaban tidak lengkap");
      if (s.jawaban && !s.opsi[s.jawaban]) m.push("Kunci tidak ada di pilihan");
    } else {
      if (s.pernyataan.length !== 3) m.push(`Pernyataan hanya ${s.pernyataan.length}`);
      if (s.jawaban === "E") m.push("Soal pernyataan hanya punya A-D");
    }
    return m;
  }

  // ---- 6. Kunci untuk mendeteksi soal kembar ----
  function sidikSoal(s) {
    const isi = [s.soal, ...(s.pernyataan || []), ...Object.values(s.opsi || {})].join("|");
    return isi.toLowerCase().replace(/[^a-z0-9]+/g, "");
  }

  // ---- 7. Tebak kode & nama mata kuliah dari judul PDF ----
  function tebakMataKuliah(header) {
    const m = (header || "").match(/^([A-Z]{3,5}\s?\d{4})\s*[-–:]?\s*(.*)$/i);
    if (!m) return { kode: "", nama: header || "" };
    const nama = m[2].toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
    return { kode: m[1].replace(/\s/g, "").toUpperCase(), nama };
  }

  const api = { extractLines, extractVisuals, tandaiBarisTabel, pasangVisual, potongVisual,
                parseSoal, parseJawaban, sidikSoal, tebakMataKuliah };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else global.PdfSoal = api;
})(typeof window !== "undefined" ? window : globalThis);
