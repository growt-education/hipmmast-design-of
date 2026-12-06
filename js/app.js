/* =========================================================
   app.js — logika editor desain
   Alurnya: input teks -> canvas | upload foto -> hapus bg ->
   geser/zoom -> html2canvas -> PNG
   ========================================================= */

import { bersihkanAlpha } from "./mask.js";

// ---------- 1. Ambil elemen yang dipakai ----------
const $ = (id) => document.getElementById(id);

const el = {
  inNama:    $("in-nama"),
  inJabatan: $("in-jabatan"),
  inFoto:    $("in-foto"),
  inSkala:   $("in-skala"),
  inKualitas:$("in-kualitas"),
  btnPangkas:$("btn-pangkas"),
  btnEdit:   $("btn-edit"),
  chkBg:     $("chk-bg"),
  btnReset:  $("btn-reset"),
  btnUnduh:  $("btn-unduh"),
  status:    $("status"),
  preview:   $("preview"),
  stage:     $("stage"),
  canvas:    $("canvas"),
  foto:      $("foto"),
  outNama:   $("out-nama"),
  outJabatan:$("out-jabatan"),
};

// Ukuran asli desain (harus sama dengan di CSS)
const CANVAS_W = 560;
const CANVAS_H = 700;

// Pengali resolusi saat ekspor: 560 x 3 = 1680 px (tajam untuk dibagikan)
const EXPORT_SCALE = 3;

// ---------- 2. Skala pratinjau ----------
// Canvas berukuran tetap 560x700. Supaya muat di layar kecil,
// kita kecilkan secara visual (CSS transform) lewat variabel --s.
// Ekspor tidak terpengaruh karena html2canvas membaca ukuran asli.
let skalaLayar = 1;

function fitPreview() {
  const maxH = window.innerHeight - 48;
  const maxW = Math.min(el.preview.clientWidth || CANVAS_W, window.innerWidth - 48);
  skalaLayar = Math.min(1, maxH / CANVAS_H, maxW / CANVAS_W);
  document.documentElement.style.setProperty("--s", skalaLayar.toFixed(4));
}
window.addEventListener("resize", fitPreview);

// ---------- 3. Teks nama & jabatan ----------
// Jika input kosong, tampilkan kata contoh dari desain.
// fitText: kecilkan font sampai teks muat di kotaknya.
function fitText(node, maxPx, maxWidth, minPx = 12) {
  let size = maxPx;
  node.style.fontSize = size + "px";
  while (node.scrollWidth > maxWidth && size > minPx) {
    size -= 0.5;
    node.style.fontSize = size + "px";
  }
}

function renderTeks() {
  el.outNama.textContent    = el.inNama.value.trim()    || "nama";
  el.outJabatan.textContent = el.inJabatan.value.trim() || "jabatan";
  fitText(el.outNama,    28, 343);   // lebar kotak 375 - padding 2x16
  fitText(el.outJabatan, 18, 520);
}
el.inNama.addEventListener("input", renderTeks);
el.inJabatan.addEventListener("input", renderTeks);

// Font web harus selesai dimuat dulu, kalau tidak ukuran teks salah hitung.
document.fonts.ready.then(renderTeks);

// ---------- 4. Posisi & ukuran foto ----------
// State disimpan sebagai angka biasa; tampilan dihitung dari angka ini.
const foto = { x: 0, y: 0, k: 1 };

function aplikasikanTransform() {
  el.foto.style.transform =
    `translate(calc(-50% + ${foto.x}px), ${foto.y}px) scale(${foto.k})`;
  el.inSkala.value = foto.k;
}

function resetFoto() {
  foto.x = 0; foto.y = 0; foto.k = 1;
  aplikasikanTransform();
}
el.btnReset.addEventListener("click", resetFoto);

el.inSkala.addEventListener("input", () => {
  foto.k = parseFloat(el.inSkala.value);
  aplikasikanTransform();
});

// Zoom dengan scroll mouse di atas foto
el.foto.addEventListener("wheel", (e) => {
  e.preventDefault();
  const langkah = e.deltaY < 0 ? 1.05 : 1 / 1.05;
  foto.k = Math.min(2.5, Math.max(0.3, foto.k * langkah));
  aplikasikanTransform();
}, { passive: false });

// Geser (drag) dengan Pointer Events: satu API untuk mouse, sentuh, dan pena.
let drag = null;

el.foto.addEventListener("pointerdown", (e) => {
  el.foto.setPointerCapture(e.pointerId);   // tetap menerima event walau kursor keluar gambar
  drag = { px: e.clientX, py: e.clientY, x0: foto.x, y0: foto.y };
});

el.foto.addEventListener("pointermove", (e) => {
  if (!drag) return;
  // Pergeseran layar dibagi skalaLayar -> jadi satuan koordinat canvas
  foto.x = drag.x0 + (e.clientX - drag.px) / skalaLayar;
  foto.y = drag.y0 + (e.clientY - drag.py) / skalaLayar;
  aplikasikanTransform();
});

const akhiriDrag = () => { drag = null; };
el.foto.addEventListener("pointerup", akhiriDrag);
el.foto.addEventListener("pointercancel", akhiriDrag);

// ---------- 5. Foto: pangkas -> hapus background -> rapikan ----------
// Alur: pilih file -> dialog pangkas -> (blob hasil pangkas) -> hapus background
//       -> rapikan tepi & potong area kosong -> tampil di desain.

// Dua versi disimpan agar checkbox bisa bolak-balik tanpa memproses ulang.
let urlAsli = null;
let urlTanpaBg = null;
let sumberFile = null;     // file asli dari pengguna (dipakai kalau mau pangkas ulang)
let tokenProses = 0;       // penanda: kalau pengguna memulai proses baru, hasil proses lama dibuang

// Foto besar (misalnya 4000 px dari kamera HP) sangat lambat diproses di browser
// dan tidak perlu: di desain foto hanya tampil ~300 px. 1600 px sudah lebih dari cukup.
const SISI_MAKS = 1600;

function setStatus(teks, error = false) {
  el.status.textContent = teks;
  el.status.classList.toggle("error", error);
}

function tampilkan(url) {
  el.foto.src = url;
  el.foto.hidden = false;
}

function aktifkanKontrolFoto(aktif) {
  el.inSkala.disabled = !aktif;
  el.btnReset.disabled = !aktif;
}

// Library hapus background (js/vendor/bg-removal.js) dimuat HANYA saat dibutuhkan.
// Alasannya: ukurannya besar; halaman tetap ringan sebelum ada foto diunggah.
// File model AI-nya (puluhan MB) diunduh library dari server resmi imgly
// dan disimpan di cache browser, jadi pemakaian berikutnya jauh lebih cepat.
let modulBg = null;
async function muatModulBg() {
  if (!modulBg) modulBg = await import("./vendor/bg-removal.js");
  return modulBg;
}

// --- 5a. Dialog pangkas (memakai Cropper.js) ---
const dlg = {
  root:  $("dlg-crop"),
  img:   $("crop-img"),
  ok:    $("crop-ok"),
  batal: $("crop-batal"),
  lewati:$("crop-lewati"),
  chips: document.querySelectorAll("#dlg-crop .chip"),
};
let cropper = null;
let urlCrop = null;

function bukaPangkas(file) {
  if (cropper) { cropper.destroy(); cropper = null; }
  if (urlCrop) URL.revokeObjectURL(urlCrop);
  urlCrop = URL.createObjectURL(file);

  dlg.chips.forEach((c) => c.classList.toggle("aktif", c.dataset.aspek === "NaN"));
  dlg.img.onload = () => {
    // Cropper harus dibuat SETELAH gambar selesai dimuat, supaya ukurannya terbaca.
    cropper = new Cropper(dlg.img, {
      viewMode: 1,          // kotak pangkas tidak boleh keluar dari gambar
      autoCropArea: 1,      // awalnya memilih seluruh gambar
      aspectRatio: NaN,     // bebas
      background: false,
      guides: true,
      checkOrientation: true, // hormati rotasi EXIF dari kamera HP
    });
  };
  dlg.img.src = urlCrop;
  if (!dlg.root.open) dlg.root.showModal();
}

function tutupPangkas() {
  if (dlg.root.open) dlg.root.close();
  if (cropper) { cropper.destroy(); cropper = null; }
}

dlg.chips.forEach((chip) => {
  chip.addEventListener("click", () => {
    dlg.chips.forEach((c) => c.classList.toggle("aktif", c === chip));
    if (cropper) cropper.setAspectRatio(parseFloat(chip.dataset.aspek)); // NaN = bebas
  });
});

function ambilHasilPangkas(penuh) {
  if (penuh) {
    const d = cropper.getImageData();
    cropper.setData({ x: 0, y: 0, width: d.naturalWidth, height: d.naturalHeight });
  }
  const canvas = cropper.getCroppedCanvas({
    maxWidth: SISI_MAKS, maxHeight: SISI_MAKS,
    imageSmoothingQuality: "high",
  });
  return new Promise((res) => canvas.toBlob(res, "image/png"));
}

dlg.ok.addEventListener("click", async () => {
  if (!cropper) return;
  const blob = await ambilHasilPangkas(false);
  tutupPangkas();
  prosesFoto(blob);
});
dlg.lewati.addEventListener("click", async () => {
  if (!cropper) return;
  const blob = await ambilHasilPangkas(true);
  tutupPangkas();
  prosesFoto(blob);
});
dlg.batal.addEventListener("click", tutupPangkas);

el.inFoto.addEventListener("change", () => {
  const file = el.inFoto.files[0];
  if (!file) return;
  sumberFile = file;
  el.btnPangkas.disabled = false;
  bukaPangkas(file);
  el.inFoto.value = "";     // supaya memilih file yang sama dua kali tetap memicu event
});
el.btnPangkas.addEventListener("click", () => { if (sumberFile) bukaPangkas(sumberFile); });

// --- 5b. Data kerja foto ---
// Dua bagian yang SELALU sejajar (ukuran sama):
//   src  = foto hasil pangkas (warna asli)
//   mask = kanvas yang kanal alpha-nya menentukan bagian mana yang terlihat
// Hasil akhir = src yang "dilubangi" mask. Dengan begini kuas manual bisa
// memulihkan bagian yang terhapus, karena warna aslinya tidak pernah hilang.
let proyek = null;   // { src, w, h, mask }

function kanvasBaru(w, h) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}

function maskPenuh(w, h) {
  const c = kanvasBaru(w, h);
  const g = c.getContext("2d");
  g.fillStyle = "#000"; g.fillRect(0, 0, w, h);
  return c;
}

// Ubah keluaran model menjadi mask yang sudah dibersihkan (lihat js/mask.js).
async function buatMask(hasilBlob, w, h) {
  const bmp = await createImageBitmap(hasilBlob);
  const c = kanvasBaru(w, h);
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  const info = bersihkanAlpha(img.data, w, h);
  if (!info.bbox || info.opak / (w * h) < 0.02) return null;   // tidak ada orang terdeteksi
  ctx.putImageData(img, 0, 0);
  return c;
}

// Gabungkan src + mask, lalu potong area transparan di sekelilingnya
// supaya orang pas menempel di dasar (di balik kotak nama).
async function keluarkanHasil(p) {
  const { w, h } = p;
  const out = kanvasBaru(w, h);
  const ctx = out.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(p.src, 0, 0);
  ctx.globalCompositeOperation = "destination-in";   // pertahankan src hanya di tempat mask opak
  ctx.drawImage(p.mask, 0, 0);
  ctx.globalCompositeOperation = "source-over";

  const d = ctx.getImageData(0, 0, w, h).data;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > 128) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;

  const pad = 2;
  minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
  maxX = Math.min(w - 1, maxX + pad); maxY = Math.min(h - 1, maxY + pad);
  const pot = kanvasBaru(maxX - minX + 1, maxY - minY + 1);
  pot.getContext("2d").drawImage(out, minX, minY, pot.width, pot.height, 0, 0, pot.width, pot.height);
  return new Promise((res) => pot.toBlob(res, "image/png"));
}

async function terapkanHasil() {
  const blob = await keluarkanHasil(proyek);
  if (!blob) return false;
  if (urlTanpaBg) URL.revokeObjectURL(urlTanpaBg);
  urlTanpaBg = URL.createObjectURL(blob);
  el.chkBg.disabled = false;
  el.chkBg.checked = true;
  tampilkan(urlTanpaBg);
  return true;
}

// --- 5c. Proses utama ---
async function prosesFoto(blobPangkas) {
  const token = ++tokenProses;

  if (urlAsli) URL.revokeObjectURL(urlAsli);
  if (urlTanpaBg) URL.revokeObjectURL(urlTanpaBg);
  urlTanpaBg = null;
  proyek = null;

  urlAsli = URL.createObjectURL(blobPangkas);
  tampilkan(urlAsli);          // langsung tampil, jangan menunggu proses AI
  resetFoto();
  aktifkanKontrolFoto(true);
  el.chkBg.disabled = true;
  el.btnUnduh.disabled = true;
  el.btnPangkas.disabled = true;
  el.btnEdit.disabled = true;

  try {
    const src = await createImageBitmap(blobPangkas);
    // Disiapkan lebih dulu (mask penuh) agar kuas manual tetap bisa dipakai
    // seandainya penghapusan otomatis gagal.
    proyek = { src, w: src.width, h: src.height, mask: maskPenuh(src.width, src.height) };

    setStatus("Memuat model hapus background… (pertama kali agak lama)");
    const { removeBackground } = await muatModulBg();

    const hasil = await removeBackground(blobPangkas, {
      model: el.inKualitas.value,          // "medium" = terbaik, "small" = cepat
      // Opsional: isi window.BG_MODEL_PATH jika file model ingin di-host sendiri.
      // Kosong = memakai server resmi imgly (default library).
      ...(window.BG_MODEL_PATH ? { publicPath: window.BG_MODEL_PATH } : {}),
      output: { format: "image/png" },
      progress: (kunci, sekarang, total) => {
        if (token !== tokenProses || !total) return;
        const persen = Math.round((sekarang / total) * 100);
        if (kunci.startsWith("fetch")) setStatus(`Mengunduh model… ${persen}%`);
        else setStatus("Menghapus background… (bisa 10–60 detik)");
      },
    });
    if (token !== tokenProses) return;

    setStatus("Merapikan tepi…");
    const mask = await buatMask(hasil, proyek.w, proyek.h);
    if (token !== tokenProses) return;

    if (!mask) {
      setStatus("Orang tidak terdeteksi, foto asli dipakai. Coba pangkas lebih dekat, atau pakai “Rapikan manual”.", true);
    } else {
      proyek.mask = mask;
      await terapkanHasil();
      setStatus("Background dihapus. Kalau ada yang kurang (mis. tangan), pakai “Rapikan manual”.");
    }
  } catch (err) {
    console.error(err);
    if (token === tokenProses)
      setStatus("Gagal menghapus otomatis (cek internet untuk mengunduh model). Kamu bisa menghapus manual lewat “Rapikan manual”.", true);
  } finally {
    if (token === tokenProses) {
      el.btnUnduh.disabled = false;
      el.btnPangkas.disabled = false;
      el.btnEdit.disabled = !proyek;
    }
  }
}

// --- 5d. Rapikan manual (kuas Hapus / Pulihkan) ---
// Kita menggambar langsung ke mask: "Hapus" mengurangi alpha, "Pulihkan" menambahnya.
const ed = {
  root:   $("dlg-edit"),
  canvas: $("edit-canvas"),
  area:   $("edit-area"),
  ukuran: $("edit-ukuran"),
  zoom:   $("edit-zoom"),
  undo:   $("edit-undo"),
  reset:  $("edit-reset"),
  batal:  $("edit-batal"),
  selesai:$("edit-selesai"),
  modes:  document.querySelectorAll("#dlg-edit [data-mode]"),
};
let es = null;   // state editor

function ukuranTampil() {
  const { w, h } = proyek;
  const s0 = Math.min(ed.area.clientWidth / w, (window.innerHeight * 0.55) / h);
  const z = parseFloat(ed.zoom.value);
  ed.canvas.style.width = Math.round(w * s0 * z) + "px";
  ed.canvas.style.height = Math.round(h * s0 * z) + "px";
}

function gambarEditor() {
  es.raf = 0;
  const { w, h, src } = proyek;
  const v = ed.canvas.getContext("2d");
  v.clearRect(0, 0, w, h);
  v.fillStyle = es.papan; v.fillRect(0, 0, w, h);         // papan catur = tanda transparan

  v.globalAlpha = 0.35; v.drawImage(src, 0, 0); v.globalAlpha = 1;   // bagian terhapus tampak pudar

  const t = es.tmp.getContext("2d");                       // hasil = src dilubangi mask
  t.globalCompositeOperation = "source-over";
  t.clearRect(0, 0, w, h);
  t.drawImage(src, 0, 0);
  t.globalCompositeOperation = "destination-in";
  t.drawImage(es.kerja, 0, 0);
  v.drawImage(es.tmp, 0, 0);

  if (es.pos) {                                            // lingkaran ukuran kuas
    const sk = w / ed.canvas.getBoundingClientRect().width;
    v.lineWidth = 1.5 * sk;
    v.strokeStyle = es.mode === "hapus" ? "#e5484d" : "#30a46c";
    v.beginPath(); v.arc(es.pos.x, es.pos.y, es.radius(), 0, Math.PI * 2); v.stroke();
  }
}
function jadwalGambar() { if (!es.raf) es.raf = requestAnimationFrame(gambarEditor); }

function titikKuas(e) {
  const r = ed.canvas.getBoundingClientRect();
  return {
    x: (e.clientX - r.left) * (ed.canvas.width / r.width),
    y: (e.clientY - r.top) * (ed.canvas.height / r.height),
  };
}

function capKuas(x, y) {
  const g = es.kerja.getContext("2d");
  const r = es.radius();
  const grad = g.createRadialGradient(x, y, r * 0.5, x, y, r);   // tepi kuas lembut
  grad.addColorStop(0, "rgba(0,0,0,1)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  g.globalCompositeOperation = es.mode === "hapus" ? "destination-out" : "source-over";
  g.fillStyle = grad;
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.globalCompositeOperation = "source-over";
}

function garisKuas(a, b) {
  const jarak = Math.hypot(b.x - a.x, b.y - a.y);
  const langkah = Math.max(1, es.radius() / 4);              // rapat agar goresan tidak putus
  for (let d = langkah; d <= jarak; d += langkah) {
    capKuas(a.x + ((b.x - a.x) * d) / jarak, a.y + ((b.y - a.y) * d) / jarak);
  }
  capKuas(b.x, b.y);
}

function simpanRiwayat() {
  const { w, h } = proyek;
  es.riwayat.push(es.kerja.getContext("2d").getImageData(0, 0, w, h));
  if (es.riwayat.length > 12) es.riwayat.shift();             // batasi memori
}

function bukaEditor() {
  if (!proyek) return;
  const { w, h, mask } = proyek;
  const kerja = kanvasBaru(w, h);
  kerja.getContext("2d").drawImage(mask, 0, 0);               // edit di salinan; batal = aman

  const pola = kanvasBaru(16, 16), pg = pola.getContext("2d");
  pg.fillStyle = "#e9ecef"; pg.fillRect(0, 0, 16, 16);
  pg.fillStyle = "#cfd4da"; pg.fillRect(0, 0, 8, 8); pg.fillRect(8, 8, 8, 8);

  ed.canvas.width = w; ed.canvas.height = h;
  es = {
    kerja, tmp: kanvasBaru(w, h), riwayat: [], mode: "hapus", pos: null, raf: 0, last: null,
    papan: ed.canvas.getContext("2d").createPattern(pola, "repeat"),
    // radius kuas dalam piksel foto = (diameter slider di layar / 2) x (piksel foto per piksel layar)
    radius: () => (parseFloat(ed.ukuran.value) / 2) * (w / ed.canvas.getBoundingClientRect().width),
  };
  ed.modes.forEach((m) => m.classList.toggle("aktif", m.dataset.mode === "hapus"));
  ed.zoom.value = 1;
  ed.root.showModal();
  requestAnimationFrame(() => { ukuranTampil(); gambarEditor(); });
}

ed.modes.forEach((m) => m.addEventListener("click", () => {
  es.mode = m.dataset.mode;
  ed.modes.forEach((x) => x.classList.toggle("aktif", x === m));
  jadwalGambar();
}));
ed.zoom.addEventListener("input", () => { ukuranTampil(); jadwalGambar(); });
ed.ukuran.addEventListener("input", jadwalGambar);

ed.canvas.addEventListener("pointerdown", (e) => {
  ed.canvas.setPointerCapture(e.pointerId);
  simpanRiwayat();
  es.last = titikKuas(e);
  es.pos = es.last;
  capKuas(es.last.x, es.last.y);
  jadwalGambar();
});
ed.canvas.addEventListener("pointermove", (e) => {
  es.pos = titikKuas(e);
  if (es.last) { garisKuas(es.last, es.pos); es.last = es.pos; }
  jadwalGambar();
});
const lepasKuas = () => { es.last = null; };
ed.canvas.addEventListener("pointerup", lepasKuas);
ed.canvas.addEventListener("pointercancel", lepasKuas);
ed.canvas.addEventListener("pointerleave", () => { es.pos = null; jadwalGambar(); });

ed.undo.addEventListener("click", () => {
  const snap = es.riwayat.pop();
  if (!snap) return;
  es.kerja.getContext("2d").putImageData(snap, 0, 0);
  jadwalGambar();
});
ed.reset.addEventListener("click", () => {
  simpanRiwayat();
  const g = es.kerja.getContext("2d");
  g.globalCompositeOperation = "source-over";
  g.clearRect(0, 0, proyek.w, proyek.h);
  g.drawImage(proyek.mask, 0, 0);                             // kembali ke hasil otomatis
  jadwalGambar();
});
ed.batal.addEventListener("click", () => ed.root.close());
ed.selesai.addEventListener("click", async () => {
  proyek.mask = es.kerja;
  const ok = await terapkanHasil();
  ed.root.close();
  setStatus(ok ? "Hasil rapikan manual diterapkan." : "Tidak ada bagian foto yang tersisa.", !ok);
});
window.addEventListener("resize", () => { if (ed.root.open) { ukuranTampil(); jadwalGambar(); } });
el.btnEdit.addEventListener("click", bukaEditor);

el.chkBg.addEventListener("change", () => {
  tampilkan(el.chkBg.checked && urlTanpaBg ? urlTanpaBg : urlAsli);
});

// ---------- 6. Ekspor ke PNG ----------
el.btnUnduh.addEventListener("click", async () => {
  el.btnUnduh.disabled = true;
  const labelAsli = el.btnUnduh.textContent;
  el.btnUnduh.textContent = "Membuat gambar…";

  try {
    await document.fonts.ready;

    const hasil = await html2canvas(el.canvas, {
      scale: EXPORT_SCALE,
      useCORS: true,
      backgroundColor: null,
      onclone: (docKlon) => {
        // Di salinan yang difoto: matikan skala pratinjau & garis bantu edit
        const c = docKlon.getElementById("canvas");
        c.style.transform = "none";
        c.classList.remove("editing");
        docKlon.getElementById("stage").style.width = CANVAS_W + "px";
        docKlon.getElementById("stage").style.height = CANVAS_H + "px";
      },
    });

    const nama = (el.inNama.value.trim() || "desain")
      .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

    const a = document.createElement("a");
    a.download = `ucapan-${nama}.png`;
    a.href = hasil.toDataURL("image/png");
    a.click();
  } catch (err) {
    console.error(err);
    setStatus("Gagal membuat PNG. Coba lagi.", true);
  } finally {
    el.btnUnduh.textContent = labelAsli;
    el.btnUnduh.disabled = false;
  }
});

// ---------- 7. Mulai ----------
fitPreview();
