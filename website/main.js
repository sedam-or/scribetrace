const COPY = {
  en: {
    "nav.steps": "3 Steps",
    "nav.features": "Features",
    "nav.download": "Download",
    "nav.docs": "Docs",
    "nav.sandbox": "Open Web Sandbox",
    "theme.light": "Theme: Light",
    "theme.dark": "Theme: Dark",
    "hero.eyebrow": "Apache-2.0 · Local-First · No Account · No Telemetry",
    "hero.title": "Remember how your reading changed.",
    "hero.sub": "A local-first research companion for Zotero and Obsidian. Ready in 3 steps, stored in open .scribetrace/ files you own.",
    "hero.cta.download": "Download v1.0.0",
    "hero.cta.web": "Try Web Sandbox",
    "hero.independent": "ScribeTrace is an independent project, not affiliated with or endorsed by Zotero or Obsidian.",
    "steps.title": "Ready in 3 steps",
    "steps.lead": "No background daemon, no forced migration. Keep reading in Zotero or your browser.",
    "steps.1.title": "Pick a Workspace",
    "steps.1.body": "Separate thesis chapters, confidential peer reviews, and side projects into isolated .scribetrace/ folders—or try Sample Project in one click.",
    "steps.2.title": "Connect Zotero or Drop PDF",
    "steps.2.body": "Read marks from local Zotero 7 on click/focus, or drop a local PDF and paste an arXiv/DOI link directly inside the Web Sandbox.",
    "steps.3.title": "Compare Milestones & Export",
    "steps.3.body": "See marks added, edited, or removed between milestones, copy quotes as Obsidian Callouts or Pandoc, and export one-way to your vault.",
    "features.title": "Built for researchers who own their notes",
    "features.1.title": "Milestone Diff Timeline",
    "features.1.body": "Compare any two reading milestones (\"First Skim\" vs \"Rebuttal\") and export the exact diff summary in Markdown.",
    "features.2.title": "Open JSONL Format + CLI",
    "features.2.body": "Every event appends to per-device .jsonl files readable without the app and verified by scribetrace-cli.",
    "features.3.title": "Forget Confidential History",
    "features.3.body": "Erase local history files for embargoed or NDA manuscripts and emit a purge record across synced devices.",
    "features.4.title": "Dual-Track: Desktop + Web",
    "features.4.body": "Run natively via Tauri (macOS, Windows, Linux) or use the client-side Web Sandbox with OpenAlex OA lookup.",
    "download.title": "Download ScribeTrace v1.0.0",
    "download.lead": "Verify every release against published SHA256SUMS on GitHub Releases.",
    "docs.title": "Documentation & Open Specification",
  },
  id: {
    "nav.steps": "3 Langkah",
    "nav.features": "Fitur",
    "nav.download": "Unduh",
    "nav.docs": "Dokumen",
    "nav.sandbox": "Buka Web Sandbox",
    "theme.light": "Tema: Terang",
    "theme.dark": "Tema: Gelap",
    "hero.eyebrow": "Apache-2.0 · Local-First · Tanpa Akun · Tanpa Telemetri",
    "hero.title": "Ingat bagaimana pemahaman bacamu berubah.",
    "hero.sub": "Pendamping riset lokal untuk Zotero dan Obsidian. Siap dalam 3 langkah, tersimpan dalam file terbuka .scribetrace/ milikmu.",
    "hero.cta.download": "Unduh v1.0.0",
    "hero.cta.web": "Coba Web Sandbox",
    "hero.independent": "ScribeTrace adalah proyek independen, tidak berafiliasi dengan atau didukung oleh Zotero maupun Obsidian.",
    "steps.title": "Siap dalam 3 langkah",
    "steps.lead": "Tanpa proses latar belakang, tanpa migrasi paksa. Tetap baca di Zotero atau browser Anda.",
    "steps.1.title": "Pilih Workspace",
    "steps.1.body": "Pisahkan bab tesis, dokumen peer review rahasia, dan riset sampingan ke folder .scribetrace/ terpisah—atau coba Sample Project dalam satu klik.",
    "steps.2.title": "Hubungkan Zotero atau Drop PDF",
    "steps.2.body": "Impor anotasi dari Zotero 7 lokal saat klik/fokus, atau jatuhkan PDF lokal dan tempel link arXiv/DOI langsung di Web Sandbox.",
    "steps.3.title": "Bandingkan Milestone & Ekspor",
    "steps.3.body": "Lihat highlight yang ditambah, diubah, atau dihapus antar milestone, salin kutipan format Obsidian/Pandoc, dan ekspor satu arah ke vault.",
    "features.title": "Dirancang untuk peneliti yang memiliki datanya sendiri",
    "features.1.title": "Timeline Diff Milestone",
    "features.1.body": "Bandingkan dua milestone bacaan (\"First Skim\" vs \"Rebuttal\") dan salin ringkasan perubahannya dalam format Markdown.",
    "features.2.title": "Format Terbuka JSONL + CLI",
    "features.2.body": "Setiap kejadian dicatat ke file .jsonl per perangkat yang tetap terbaca tanpa aplikasi dan diverifikasi oleh scribetrace-cli.",
    "features.3.title": "Hapus Riwayat Rahasia (Forget)",
    "features.3.body": "Hapus file riwayat lokal untuk naskah NDA/rahasia dan catat penanda purge untuk perangkat tersinkronisasi.",
    "features.4.title": "Dual-Track: Desktop + Web",
    "features.4.body": "Jalankan secara native via Tauri (macOS, Windows, Linux) atau gunakan Web Sandbox client-side dengan resolusi OpenAlex OA.",
    "download.title": "Unduh ScribeTrace v1.0.0",
    "download.lead": "Verifikasi setiap rilis menggunakan SHA256SUMS yang diterbitkan di GitHub Releases.",
    "docs.title": "Dokumentasi & Spesifikasi Terbuka",
  },
};

let lang = "en";
let theme = "light";

function applyLang() {
  document.documentElement.lang = lang;
  const dict = COPY[lang];
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (key && dict[key]) el.textContent = dict[key];
  });
  const themeBtn = document.getElementById("theme-toggle");
  if (themeBtn) themeBtn.textContent = dict[theme === "light" ? "theme.light" : "theme.dark"];
}

document.getElementById("lang-toggle")?.addEventListener("click", () => {
  lang = lang === "en" ? "id" : "en";
  applyLang();
});

document.getElementById("theme-toggle")?.addEventListener("click", () => {
  theme = theme === "light" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", theme);
  applyLang();
});
