# ChatGPT Content Cleaner for Blogger — v1.2.0

## Perbaikan
- Pemindaian semua frame/iframe.
- Deteksi body `designMode`, `contenteditable`, role textbox, editor Compose, dan CodeMirror.
- Pemilihan kandidat berdasarkan petunjuk editor, bukan hanya panjang teks.
- Perbaikan regex pembersih Markdown.

## Instalasi / update
1. Ekstrak ZIP.
2. Buka `chrome://extensions`.
3. Hapus versi lama atau klik tombol **Reload** pada extension yang sudah dipasang.
4. Klik **Load unpacked** dan pilih folder hasil ekstrak versi 1.2.0 (jika memasang ulang).
5. Refresh tab Blogger setelah extension diperbarui.

## Penggunaan
1. Buka halaman edit postingan Blogger.
2. Pastikan konten sudah muncul di editor. Coba mode Compose terlebih dahulu.
3. Klik extension → **Ambil HTML dari Blogger**. Hasil bersih otomatis ditulis kembali ke editor jika opsi **Ganti otomatis** dicentang.
4. Atau klik **Ganti Konten di Blogger** untuk menulis hasil yang ada di kotak hasil.
5. **Salin HTML (cadangan)** tetap tersedia jika ingin menempel manual.

## Privasi
Konten dibaca hanya dari tab aktif saat tombol ditekan. Tidak ada server eksternal dan tidak ada pengiriman data.

## Perbaikan v1.4.0
- Tombol **Ganti Konten di Blogger**: konten bersih langsung ditulis ke editor (Compose/designMode, contenteditable, CodeMirror, atau textarea lama) tanpa copy-paste manual.
- Opsi **Ganti otomatis di editor setelah diambil**.
- Menghindari menulis ke kolom judul, toolbar, atau kolom pencarian.

## Perbaikan v1.4.1
- Penulisan ke editor Compose kini memakai `execCommand("insertHTML")` (event trusted) agar model/autosave Blogger ikut berubah, bukan hanya tampilan.
- Deteksi dua tahap: kandidat editor ditemukan dulu di semua frame, lalu konten ditulis hanya ke frame & jenis editor terbaik (berdasarkan hasil pengambilan sebelumnya).
- Bonus skor untuk frame/jenis editor yang sama dengan hasil "Ambil HTML", dan untuk editor yang sedang difokus.
- Filter kolom judul diperluas untuk istilah Bahasa Indonesia (judul, cari, label, tag).

## Perbaikan v1.5.0
- Konten ditulis kembali ke **elemen yang sama persis** dengan sumber pengambilan (DOM path + frame id), sehingga target tidak meleset.
- Verifikasi hasil: jumlah karakter sebelum/sesudah penulisan dibandingkan; jika editor menolak, muncul peringatan.
- Pembersihan kini tidak menyentuh isi `table`, `pre`, dan `code` — tabel dan gambar aman.
- Panel **Diagnostik** di popup + tombol **Salin Diagnostik** untuk melaporkan masalah (struktur frame, elemen editor, kandidat, hasil tulis).

## Perbaikan v1.6.x
- Dukungan editor HTML view Blogger yang tidak memaparkan API CodeMirror: konten diambil/ditulis lewat textarea tersembunyi sumber HTML + event `input` (jalur ketikan asli).
- Prioritas sumber yang terlihat di layar, bukan editor tersembunyi.
- **Karakter tak terlihat (zero-width space) dari ChatGPT dibersihkan** saat pembersihan maupun saat menyalin.

## Perbaikan v1.3.0
- Mengambil isi HTML editor CodeMirror melalui API `getValue()` agar nomor baris tidak ikut tersalin.
- Fallback CodeMirror mengabaikan gutter nomor baris.
- Memprioritaskan source editor yang sebenarnya dibanding teks tampilan / toolbar.
