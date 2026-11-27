# ScribeTrace: Value Proposition Design, USP, Information Architecture & Validation

**Date:** 2026-11-26  
**Status:** Strategic & UX Baseline (v2.0)  
**Related:** [BUSINESS](BUSINESS.md) · [BRAND](BRAND.md) · [REQUIREMENTS](REQUIREMENTS.md) · [ARCHITECTURE](ARCHITECTURE.md) · [STRESS-TEST](STRESS-TEST.md) · [3-Step Journey](debate/08-links-and-3-step.md)

---

## 1. Value Proposition Design (Osterwalder Canvas)

### A. Customer Profile (Peneliti, PhD/Postdoc, *Power Readers*)
- **Customer Jobs:**
  - *Functional:* Membaca dan menandai PDF berlapis waktu (dari *first skim* ke *methods check* hingga *rebuttal/tesis*), menyalin kutipan bersitasi ke Obsidian/Markdown, memisahkan proyek riset berbeda (*Multi-Workspace*), serta mengisolasi naskah rahasia (*peer review* / NDA).
  - *Social & Emotional:* Percaya diri mempertahankan argumen karena jejak pemahaman terdokumentasi; tenang karena kendali penuh atas data riset (*data sovereignty*, tanpa *cloud lock-in*).
- **Customer Pains:**
  1. *Memory Loss:* Zotero hanya menyimpan kondisi anotasi terakhir; highlight yang dihapus atau direvisi bulan lalu hilang tanpa jejak.
  2. *Setup Fatigue:* Plugin Obsidian (*Zotero Integration* + *Better BibTeX* + template) rapuh dan membutuhkan konfigurasi teknis yang tinggi.
  3. *Context Mixing:* Proyek tesis bercampur dengan dokumen *peer review* rahasia atau ide sampingan.
  4. *Install Friction:* Ingin cepat membaca 1 link arXiv/DOI di browser tanpa harus menginstal dan menyinkronkan aplikasi desktop terlebih dahulu.
- **Customer Gains:**
  - Melihat evolusi pemikiran antar waktu dalam hitungan detik.
  - Kutipan siap tempel ke Obsidian/Pandoc dalam satu klik.
  - File riwayat terbuka (`.scribetrace/`) yang tetap terbaca tanpa ketergantungan aplikasi.

### B. Value Map
- **Pain Relievers:**
  - **Milestone Timeline & Diff:** Menampilkan secara eksplisit apa yang `+ Added`, `~ Edited`, dan `- Removed` di antara dua *milestone*.
  - **Multi-Workspace Isolation:** Memisahkan setiap topik/kategori riset ke folder `.scribetrace/` tersendiri (termasuk tombol *Forget History* untuk dokumen NDA).
  - **Instant Web Sandbox:** Drop PDF lokal atau paste DOI/arXiv → langsung baca dan *trace* di browser (WASM + OPFS + Serverless OA Proxy).
- **Gain Creators:**
  - **1-Click Quote Presets:** Obsidian Callout, Pandoc `[@key, p. X]`, dan Plain citation.
  - **Open Format Forever (`.scribetrace/` JSONL + `scribetrace-cli`):** Data selalu portabel dan dapat diolah skrip.

---

## 2. Unique Selling Point (USP)

> **"Satu-satunya pendamping riset *local-first* yang merekam evolusi pemahaman Anda atas sebuah paper (*milestone diff* untuk highlight & catatan) dalam file terbuka `.scribetrace/`—tanpa memaksa Anda meninggalkan Zotero atau Obsidian, dan siap dalam 3 langkah."**

### Tiga Pilar Pembeda
1. **Temporal Reading History (*Milestone Diff*):** Alat lain (Zotero, Readwise, Hypothesis, Paperpile) hanya menyimpan *snapshot* terakhir; ScribeTrace menyimpan perjalanan berpikirnya.
2. **Tool-Neutral Open Format (`.scribetrace/` + CLI):** Bebas *vendor lock-in*; tetap terbaca dan valid tanpa aplikasi.
3. **Dual-Track Continuity:** Satu *core engine* Rust (`src-core` native & WASM) melayani **Desktop Companion** dan **Web Sandbox** secara konsisten.

---

## 3. Prinsip Produk & Tagline: `"Siap dalam 3 langkah"`

Berdasarkan riset *onboarding* & beban kognitif (NN/g: *Mobile-App Onboarding*, *Progressive Disclosure*, *Minimize Cognitive Load*):
- Tur *onboarding* panjang dengan banyak modal/kartu di awal meningkatkan *interaction cost* dan *memory strain*.
- Antarmuka harus *self-evident* dan hanya menampilkan opsi terpenting di awal (*progressive disclosure*), dengan *smart defaults* (seperti **Sample Project**).

Karena itu, **"Siap dalam 3 langkah"** (*Ready in 3 steps*) ditetapkan sebagai **Engineering & UX Constraint** untuk setiap alur utama (selaras dengan aturan `3-3-3-3` pada [Round 8](debate/08-links-and-3-step.md)):

- **Tagline Utama (Outcome — selaras [BRAND](BRAND.md)):**
  - EN: **"Remember how your reading changed."**
  - ID: **"Ingat bagaimana pemahaman bacamu berubah."**
- **Sub-tagline / Janji Operasional:**
  - EN: *"A local-first research companion for Zotero and Obsidian. **Ready in 3 steps**, stored in open files you own."*
  - ID: *"Pendamping riset lokal untuk Zotero dan Obsidian. **Siap dalam 3 langkah**, tersimpan dalam file terbuka milikmu."*

---

## 4. Information Architecture (IA) & User Flow

Mengikuti pemisahan IA (struktur objek & taksonomi) dan *Navigation UI* (NN/g), kedalaman struktur dibatasi maksimal **3 level**:

```text
Level 1: Context Scope
├── Track (Desktop Companion | Web Sandbox)
└── Workspace (Isolasi topik & privasi: mis. Thesis Ch.2 / Peer Review NDA / Side Research)
    │
Level 2: Collection & Objects
└── Paper Library (Search + Filter: All / Recent / #tag)
    │
Level 3: 3-Pane Focused Workspace (Progressive Disclosure)
├── Left Pane   : Library List (navigasi cepat antar paper dalam workspace aktif)
├── Center Pane : Journal / PDF Reader Preview (2-Col PDF / Reflowable Mode / Snapshot Figure)
└── Right Pane  : 3 Tab Terfokus
                  ├── [Primary]   Timeline & Diff (From → To, +Added / ~Edited / -Removed)
                  ├── [Secondary] Notes (`note.md` + riwayat revisi)
                  └── [Secondary] Quote & Export (Presets, Obsidian Export, Forget History)
```

### User Flow Utama ("Siap dalam 3 langkah")
1. **Desktop First-Run (Target ≤ 5 menit; Sample Mode ≤ 10 detik):**
   1. Pilih atau buat **Workspace** *(atau 1-klik **Sample Project** untuk melihat hasil instan)*.
   2. Hubungkan **Zotero Lokal** (`127.0.0.1:23119`, indikator status langsung).
   3. Impor *marks* → salin kutipan atau lihat **Milestone Diff**.
2. **Web Sandbox Zero-Install (Target ≤ 30 detik):**
   1. Drop PDF lokal *atau* Paste DOI / arXiv link.
   2. Baca & tandai *(2-Col PDF / Reflowable / Snapshot Figure)*.
   3. Export `.scribetrace/` atau salin kutipan Markdown.
3. **Everyday Reading Loop:**
   1. Baca & highlight di Zotero seperti biasa.
   2. Buka ScribeTrace *(On-Focus Check otomatis mendeteksi highlight baru tanpa background daemon)*.
   3. Klik **Record Milestone** → lihat *"What changed"*.

---

## 5. Protokol Validasi IA & User Flow (3-Gate Protocol)

Mengacu pada prinsip NN/g (*"If you're not checking, you're guessing"*) dan [STRESS-TEST](STRESS-TEST.md) (`ST-01`, `ST-03`):

| Gerbang Validasi | Metode | Cara Eksekusi | Kriteria Lolos (Pass Gate) |
| :--- | :--- | :--- | :--- |
| **Gate 1: Struktur & Penamaan IA** *(Pra-coding)* | **Card Sorting + Tree Testing** (NN/g) | Rekrut 5–8 peneliti. Uji struktur teks murni (tanpa UI) dengan 5 skenario tugas (mis. *"Isolasi paper NDA"*, *"Bandingkan highlight bulan lalu vs hari ini"*, *"Export ke Obsidian"*). | **≥ 85% direct success** pada percobaan pertama tanpa salah menafsirkan label (*Workspace*, *Marks*, *Milestones*, *Forget*). |
| **Gate 2: Alur "Siap dalam 3 langkah"** *(Prototype / First-Build)* | **Unassisted Usability & First-Click Test** (`ST-03`) | Berikan prototype/build ke 5 pengguna eksternal tanpa panduan moderator. Ukur jumlah langkah dan waktu hingga nilai pertama (*First Value*). | **≥ 4 dari 5 pengguna** menyelesaikan *Setup → First Import → Copy Quote* dalam **≤ 5 menit** (Desktop) atau **≤ 30 detik** (Web Drop PDF/OA Link). |
| **Gate 3: Validasi Nilai Inti** *(Field Study)* | **5-Day Diary Study** (`ST-01`) | 8 peneliti menggunakan ScribeTrace untuk 3 paper nyata selama 5 hari. Amati apakah fitur *Timeline & Diff* dibuka kembali tanpa diingatkan. | **≥ 4 dari 8 peneliti** membuka **Timeline & Diff** minimal **2 kali** secara sukarela. Jika gagal, pertahankan alur 3 langkah untuk jembatan Zotero→Obsidian + Web PDF dan turunkan *History* menjadi fitur sekunder. |
