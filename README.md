# Editor Desain Ucapan HIPMMAST

## Jalankan lokal
Jangan buka index.html dengan klik dua kali (file://) — fitur Unduh PNG akan gagal.
Jalankan server lokal:

    python3 -m http.server 8000

lalu buka http://localhost:8000

## Fitur foto
- Pilih foto -> dialog pangkas (bebas / 1:1 / 4:5 / 3:4) -> hapus background otomatis.
- Tombol "Pangkas foto" membuka lagi foto asli untuk dipangkas ulang.
- "Rapikan manual": kuas Hapus (buang sisa latar) dan Pulihkan (kembalikan bagian yang ikut terhapus, mis. tangan), ada zoom dan Urungkan.
- Pembersih otomatis (js/mask.js) membuang garis/benda tipis dan objek terpisah di sekitar orang.
- Kualitas "Terbaik" lebih lambat tapi tepinya lebih rapi; "Cepat" untuk percobaan.
- Model AI (puluhan MB) diunduh sekali dari server imgly lalu disimpan di cache browser,
  jadi butuh internet saat pertama kali dipakai.

## Ganti aset (pakai nama file yang sama)
- assets/gedung.png        foto gedung background
- assets/logo.png          logo HIPMMAST (PNG, idealnya persegi)
- assets/ornamen-kiri.png  ornamen segitiga kiri atas (latar transparan)
- assets/ornamen-titik.png titik-titik kanan atas (latar transparan)

## Deploy ke GitHub Pages
1. Push semua file ke repo (index.html harus di root repo).
2. Settings > Pages > Source: "Deploy from a branch" > branch main, folder /(root).
3. Tunggu satu-dua menit, buka https://USERNAME.github.io/NAMA-REPO/
