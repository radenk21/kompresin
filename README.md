# Kompresin

Web app untuk mengompres JPG, PNG, WebP, dan PDF. Semua proses berjalan di browser, file tidak diunggah.

## Fitur
- Target ukuran (mis. 200 KB) atau atur skala dan kualitas manual, ukuran hasil langsung tampil
- Banyak file sekaligus, keluaran JPG, WebP, atau PDF
- Putar, hitam putih, watermark, pratinjau sebelum dan sesudah

PDF diubah menjadi gambar per halaman (maks. 40 halaman), jadi teks tidak bisa diseleksi lagi.

## Menjalankan
    npm start   # lalu buka http://localhost:8000
    npm test

## Deploy ke GitHub Pages
Settings → Pages → Deploy from a branch → `main`, folder `/ (root)`.

Pustaka di `vendor/`: PDF.js (Apache-2.0) dan pdf-lib (MIT).
