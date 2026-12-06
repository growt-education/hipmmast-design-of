/* =========================================================
   mask.js — membersihkan hasil hapus background
   Fungsi murni (tanpa DOM) supaya mudah diuji.

   Masalah yang diselesaikan:
   1. Benda tipis di dekat orang (tiang, kabel, tali) ikut terdeteksi
      -> dibuang dengan "opening" morfologi + buang komponen terpisah.
   2. Area yang ragu-ragu (alpha sedang, misalnya tangan) jangan
      dibuat lebih transparan -> pemetaan alpha dibuat longgar.
   ========================================================= */

// Integral image: jumlah piksel "1" dalam kotak apa pun bisa dihitung
// dalam waktu tetap (4 pembacaan), berapa pun ukuran kotaknya.
function integral(bin, w, h) {
  const W = w + 1;
  const I = new Int32Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let baris = 0;
    for (let x = 0; x < w; x++) {
      baris += bin[y * w + x];
      I[(y + 1) * W + x + 1] = I[y * W + x + 1] + baris;
    }
  }
  return I;
}

function jumlahKotak(I, W, x0, y0, x1, y1) {
  return I[(y1 + 1) * W + x1 + 1] - I[y0 * W + x1 + 1] - I[(y1 + 1) * W + x0] + I[y0 * W + x0];
}

// Erosi: piksel tetap 1 hanya jika SELURUH kotak (2r+1) di sekitarnya 1.
// Bagian di luar gambar dianggap 1, agar tubuh yang menyentuh tepi bawah
// foto tidak ikut terkikis.
function erosi(bin, w, h, r) {
  const I = integral(bin, w, h), W = w + 1, out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
      out[y * w + x] = jumlahKotak(I, W, x0, y0, x1, y1) === (x1 - x0 + 1) * (y1 - y0 + 1) ? 1 : 0;
    }
  }
  return out;
}

// Dilasi: piksel jadi 1 jika ADA 1 di dalam kotak sekitarnya.
function dilasi(bin, w, h, r) {
  const I = integral(bin, w, h), W = w + 1, out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
      out[y * w + x] = jumlahKotak(I, W, x0, y0, x1, y1) > 0 ? 1 : 0;
    }
  }
  return out;
}

// Beri nomor pada tiap bagian yang saling bersambung (4 arah).
function labelKomponen(bin, w, h) {
  const label = new Int32Array(w * h);
  const ukuran = [0];
  const tumpukan = new Int32Array(w * h);
  let n = 0;
  for (let s = 0; s < w * h; s++) {
    if (!bin[s] || label[s]) continue;
    n++;
    let sp = 0, count = 0;
    tumpukan[sp++] = s; label[s] = n;
    while (sp) {
      const p = tumpukan[--sp]; count++;
      const x = p % w, y = (p - x) / w;
      if (x > 0     && bin[p - 1] && !label[p - 1]) { label[p - 1] = n; tumpukan[sp++] = p - 1; }
      if (x < w - 1 && bin[p + 1] && !label[p + 1]) { label[p + 1] = n; tumpukan[sp++] = p + 1; }
      if (y > 0     && bin[p - w] && !label[p - w]) { label[p - w] = n; tumpukan[sp++] = p - w; }
      if (y < h - 1 && bin[p + w] && !label[p + w]) { label[p + w] = n; tumpukan[sp++] = p + w; }
    }
    ukuran.push(count);
  }
  return { label, ukuran, n };
}

// Simpan hanya bagian yang cukup besar dibanding yang terbesar.
function simpanKomponenBesar(bin, w, h, rasioMin) {
  const { label, ukuran, n } = labelKomponen(bin, w, h);
  if (n === 0) return null;
  const terbesar = Math.max(...ukuran);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (label[i] && ukuran[label[i]] >= terbesar * rasioMin) out[i] = 1;
  }
  return out;
}

/**
 * Membersihkan kanal alpha pada data RGBA (Uint8ClampedArray), langsung di tempat.
 * Mengembalikan { opak, bbox } — bbox null jika tidak ada yang tersisa.
 */
export function bersihkanAlpha(data, w, h, opsi = {}) {
  const LOW = opsi.low ?? 12;     // alpha <= LOW dianggap transparan
  const HIGH = opsi.high ?? 200;  // alpha >= HIGH dianggap solid (lebih longgar dari sebelumnya)
  const n = w * h;
  const bin = new Uint8Array(n);

  // 1) Pemetaan alpha: bersihkan kabut tipis, tapi area ragu-ragu tidak dikikis.
  for (let i = 0; i < n; i++) {
    let a = data[i * 4 + 3];
    a = a <= LOW ? 0 : a >= HIGH ? 255 : Math.round(((a - LOW) / (HIGH - LOW)) * 255);
    data[i * 4 + 3] = a;
    bin[i] = a > 128 ? 1 : 0;
  }

  // 2) Buang benda tipis & objek terpisah.
  //    - Opening (erosi lalu dilasi) menghapus bagian yang lebih sempit dari ~2r piksel.
  //    - Komponen kecil yang terpisah dari tubuh utama dibuang.
  //    - Hasil akhir = alpha asli, tapi hanya di dekat (jarak 2r) bagian yang lolos,
  //      sehingga jari/rambut halus yang menempel ke tubuh tetap utuh.
  const r = Math.max(2, Math.round(Math.max(w, h) * (opsi.radiusRasio ?? 0.0045)));
  const terbuka = dilasi(erosi(bin, w, h, r), w, h, r);
  const utama = simpanKomponenBesar(terbuka, w, h, opsi.rasioKomponen ?? 0.08);

  if (utama) {
    const boleh = dilasi(utama, w, h, r * 2);

    // (a) Bagian PADAT yang jauh dari tubuh utama = garis/benda tipis -> dibuang,
    //     beserta lingkaran kecil di sekelilingnya (bayangan/tepi lembutnya).
    const terbuang = new Uint8Array(n);
    let adaTerbuang = false;
    for (let i = 0; i < n; i++) if (bin[i] && !boleh[i]) { terbuang[i] = 1; adaTerbuang = true; }
    const matikan = adaTerbuang ? dilasi(terbuang, w, h, r) : null;

    // (b) Area ragu-ragu (alpha sedang, mis. tangan) DIPERTAHANKAN selama
    //     masih bersambung ke tubuh. Yang melayang sendiri (kabut) dibuang.
    const lemah = new Uint8Array(n);
    for (let i = 0; i < n; i++) lemah[i] = data[i * 4 + 3] > 20 ? 1 : 0;
    const { label, n: jumlah } = labelKomponen(lemah, w, h);
    const simpan = new Uint8Array(jumlah + 1);
    for (let i = 0; i < n; i++) if (bin[i] && boleh[i]) simpan[label[i]] = 1;

    for (let i = 0; i < n; i++) {
      if (!simpan[label[i]] || (matikan && matikan[i])) data[i * 4 + 3] = 0;
    }
  }

  // 3) Hitung kotak batas & luas yang terlihat.
  let minX = w, minY = h, maxX = -1, maxY = -1, opak = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 128) {
        opak++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return { opak, bbox: maxX < 0 ? null : { minX, minY, maxX, maxY } };
}
