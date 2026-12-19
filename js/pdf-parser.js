// =====================================================================
// PEMBACA PDF BANK SOAL
// Format yang dikenali:
//   12. Teks soal....
//   A. pilihan A          (pilihan ganda biasa, A sampai E)
//   1) pernyataan 1       (soal 3 pernyataan)
//   Jawaban: B            atau  Jawaban: D (semua benar)
//                         atau  Jawaban: A (Pernyataan 1 dan 2 Benar)
//                         atau  Jawaban: Pernyataan benar: 1, 2, dan 3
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
        lines.push(text.replace(/\s+/g, " ").trim());
      }
    }
    return lines;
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

  // ---- 3. Baca baris menjadi daftar soal ----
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
      const line = raw.trim();
      if (!line) continue;
      if (/^halaman\s+\d+$/i.test(line)) continue;
      if (/^PILIHLAH!?$/i.test(line)) { bagian = null; continue; }

      // judul mata kuliah di awal (sebelum soal nomor 1)
      if (!cur && soalList.length === 0 && !/^\d+\./.test(line)) {
        if (!header) header = line;
        continue;
      }

      // Nomor soal baru: "12. ...."
      // (pakai titik; "1)" dengan kurung adalah pernyataan, bukan nomor soal)
      const mNo = line.match(/^(\d{1,4})\s*\.\s*(.*)$/);
      if (mNo) {
        const no = parseInt(mNo[1], 10);
        // soal baru jika: belum ada soal, nomornya berurutan, atau soal sebelumnya sudah punya jawaban
        if (cur === null || no === lastNo + 1 || (cur.jawabanTeks && no > lastNo)) {
          selesai();
          cur = { no, soal: mNo[2], opsi: {}, pernyataan: [], jawaban: "", jawabanTeks: "", tipe: "pg" };
          bagian = { jenis: "soal" };
          lastNo = no;
          continue;
        }
      }
      if (!cur) continue;

      // Kunci jawaban
      const mJwb = line.match(/^(kunci\s*)?jawaban(\s*benar)?\s*[:=]\s*(.*)$/i);
      if (mJwb) {
        cur.jawabanTeks = mJwb[3];
        cur.jawaban = parseJawaban(mJwb[3]);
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
      const mOpsi = line.match(/^([A-E])\s*[.)]\s*(.*)$/);
      if (mOpsi && !cur.jawabanTeks) {
        const kunci = mOpsi[1];
        const urutanBenar = "ABCDE".indexOf(kunci) === Object.keys(cur.opsi).length;
        if (urutanBenar) {
          cur.opsi[kunci] = mOpsi[2];
          bagian = { jenis: "opsi", kunci };
          continue;
        }
      }

      tambah(line);
    }
    selesai();
    return { header, soal: soalList };
  }

  // ---- 4. Tandai soal yang perlu dicek admin ----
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

  // ---- 5. Kunci untuk mendeteksi soal kembar ----
  function sidikSoal(s) {
    const isi = [s.soal, ...(s.pernyataan || []), ...Object.values(s.opsi || {})].join("|");
    return isi.toLowerCase().replace(/[^a-z0-9]+/g, "");
  }

  // ---- 6. Tebak kode & nama mata kuliah dari judul PDF ----
  function tebakMataKuliah(header) {
    const m = (header || "").match(/^([A-Z]{3,5}\s?\d{4})\s*[-–:]?\s*(.*)$/i);
    if (!m) return { kode: "", nama: header || "" };
    const nama = m[2].toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
    return { kode: m[1].replace(/\s/g, "").toUpperCase(), nama };
  }

  const api = { extractLines, parseSoal, parseJawaban, sidikSoal, tebakMataKuliah };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else global.PdfSoal = api;
})(typeof window !== "undefined" ? window : globalThis);
