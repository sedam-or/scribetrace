# ScribeTrace: SWOT Analysis & Product Improvement Plan

**Date:** 2026-11-25  
**Status:** Draft for strategic review  
**Context:** Evaluasi produk, adopsi pengguna, dan rencana perubahan fitur untuk ScribeTrace (Stage 1 -> v1.0).

---

## 1. Analisis SWOT

### Strengths (Kekuatan)
1. **Arsitektur Local-First & Zero Lock-In:** Format terbuka `.scribetrace/` (append-only JSONL per device) + `scribetrace-cli` memastikan data dimiliki penuh oleh pengguna dan dapat dibaca tanpa aplikasi.
2. **Keamanan & Privasi Kelas Atas:** Desain *GET-only broker* ke `127.0.0.1:23119`, tanpa telemetri, tanpa akun, dan fitur *"Forget this paper's history"* (`R-16`) untuk dokumen rahasia/NDA.
3. **Fondasi Teknis Ringan:** Rust + Tauri v2 jauh lebih hemat memori dibanding Electron, sesuai dengan janji *companion app* yang cepat.

### Weaknesses (Kelemahan Kritis)
1. **Masalah Cold-Start & Nilai Hari Pertama (Day-1 Value):** Proposisi utama adalah *history* ("bagaimana pemahaman saya berubah"), padahal di hari ke-1 pengguna baru belum memiliki riwayat. Tanpa manfaat instan di hari pertama, risiko *churn* tinggi.
2. **Friksi Kebiasaan (Manual Refresh — `R-02`):** Prinsip *"no background process, only contact Zotero on user click"* menuntut pengguna selalu ingat menekan Refresh setelah membaca di Zotero. Jika lupa beberapa kali, *timeline milestone* menjadi tidak lengkap.
3. **Target Rilis Awal Linux-First:** Mayoritas akademisi/peneliti menggunakan macOS dan Windows. Rilis awal AppImage Linux saja mempersempit *feedback loop* pasar.
4. **Ketidaksinkronan Repo & Dokumentasi:** `README.md` masih menulis *"pre-alpha, design phase. Nothing to install yet"*, padahal implementasi di `src-core/`, `src-tauri/`, `src-cli/`, dan `src/` sudah berjalan (Slice 4).

### Opportunities (Peluang)
1. **Ekosistem Zotero 7 + Obsidian:** Banyak peneliti lelah dengan setup plugin Obsidian yang kompleks (Better BibTeX, Nunjucks template). Jembatan *zero-config* Zotero → Obsidian memiliki permintaan tinggi.
2. **Kebutuhan Literature Review & Rebuttal Akademik:** Ringkasan *diff* antar *milestone* ("First Skim" vs "Rebuttal") dalam format Markdown siap tempel sangat berguna untuk penyusunan tesis/jurnal.
3. **Hibah Open-Source:** Arsitektur *local-first* + *open format* + privasi riset cocok dengan profil pendanaan riset terbuka (misalnya NLnet / RSE grants).

### Threats (Ancaman)
1. **Obsidian + Git / Plugin Komunitas (`PDF++`):** Pengguna *power-user* sudah memakai Git untuk melacak perubahan catatan Markdown. Jika Zotero atau plugin Obsidian merilis fitur *snapshot diff* sederhana, alasan memakai aplikasi terpisah bisa melemah.
2. **Perubahan API Lokal Zotero (`ST-02`):** Endpoint `127.0.0.1:23119` tidak mendokumentasikan struktur anotasi sebagai kontrak stabil; pembaruan Zotero dapat memutus alur impor.
3. **Jebakan Scope Creep Stage 2 (Own PDF Reader — `R-30` s.d. `R-33`):** Membangun PDF reader sendiri menguras energi *maintainer* dan bersaing langsung dengan Zotero Reader / Sioyek tanpa memperkuat diferensiasi inti.

---

## 2. Rencana Perubahan, Perbaikan, Penghapusan & Penambahan Fitur

### A. REMOVE / DEFER (Hapus atau Bekukan)
1. **Bekukan Stage 2 (Own PDF & Markdown Reader):** Fokuskan ScribeTrace 100% sebagai *History & Synthesis Engine* di samping Zotero & Obsidian, bukan menggantikan PDF reader mereka.
2. **Kurangi Friksi Dialog Konfirmasi Berlebihan (`R-35`):** Berikan opsi *"Don't ask again for local `zotero://` links"* agar navigasi kembali ke PDF di Zotero tidak lambat (tetap pertahankan dialog konfirmasi ketat untuk tautan eksternal `https://` / DOI).

### B. FIX (Perbaiki Segera)
1. **Sinkronkan `README.md` & Tambahkan "10-Second Demo Mode":** Perbarui status di `README.md` dan sediakan tombol **"Try with Sample Project"** di layar awal (memanfaatkan `spec/sample-project/`) agar pengguna atau peninjau bisa mencoba *timeline diff* tanpa harus setup Zotero terlebih dahulu.
2. **Ubah Rilis v1.0 ke Cross-Platform (macOS + Windows + Linux):** Siapkan *build matrix* GitHub Actions untuk `.dmg`, `.msi`/`.exe`, dan AppImage sejak rilis awal.

### C. CHANGE (Ubah Pendekatan Produk & UX)
1. **Ubah Hook Hari Pertama:** Jadikan **1-Click Copy Quote with Citation** (`R-15`) dan **Clean Export to Obsidian** (`R-17`) sebagai nilai instan Hari ke-1, sementara **History & Milestone Diff** bekerja di belakangnya sebagai nilai jangka panjang (*retention*).
2. **Ganti "Manual Click Only" dengan "On-Focus Refresh Prompt":** Tetap tanpa *background daemon* atau *polling* saat idle, tetapi saat jendela ScribeTrace dibuka/mendapat fokus, lakukan 1x pengecekan cepat ke `127.0.0.1:23119` dan tampilkan banner jika ada anotasi baru.

### D. ADD (Tambahkan Fitur Bernilai Tinggi)
1. **Pencarian & Filter Koleksi/Tag Zotero + "Recently Annotated":** Tampilkan 5 *paper* yang terakhir dianotasi di Zotero di bagian atas agar proses impor memakan waktu < 1 menit.
2. **Template Quote yang Bisa Dikustomisasi:** Sediakan 3–4 *preset* ringan (Obsidian Callout, Pandoc `[@citekey, p. X]`, Plain Quote, APA/IEEE).
3. **Export "Milestone Diff Summary" (Markdown):** Fitur menyalin ringkasan perubahan antar dua *milestone* dalam format Markdown siap tempel ke catatan riset/log mingguan di Obsidian.
