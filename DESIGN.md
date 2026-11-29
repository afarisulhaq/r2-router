---
name: R2 Hub
description: Gateway S3 terpadu untuk banyak akun Cloudflare R2, gelap, presisi, berbingkai garis tipis.
source: index.html
colors:
  canvas: "#09090b"
  panel: "#09090b"
  surface: "#18181b"
  surface-soft: "#18181b40"
  line: "#27272acc"
  line-firm: "#27272a"
  line-strong: "#3f3f46"
  hover: "#27272a"
  ink: "#f4f4f5"
  ink-strong: "#fafafa"
  ink-2: "#a1a1aa"
  ink-3: "#71717a"
  ink-4: "#52525b"
  primary: "#f97316"
  primary-hover: "#fb923c"
  primary-ink: "#09090b"
  primary-text: "#fb923c"
  primary-soft: "#f9731626"
  primary-soft-line: "#f9731659"
  success: "#34d399"
  warning: "#fbbf24"
  danger: "#fb7185"
  cta-light: "#f4f4f5"
  cta-light-hover: "#ffffff"
typography:
  hero:
    fontFamily: "Plus Jakarta Sans, -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: "48px (30px di mobile)"
    fontWeight: 700
    lineHeight: 1.12
    letterSpacing: "-0.025em"
  section:
    fontFamily: "Plus Jakarta Sans"
    fontSize: "20px"
    fontWeight: 600
    letterSpacing: "-0.025em"
  page-title:
    fontFamily: "Plus Jakarta Sans"
    fontSize: "16px (18px di sm ke atas)"
    fontWeight: 600
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Plus Jakarta Sans"
    fontSize: "12px"
    fontWeight: 500
  eyebrow:
    fontFamily: "Geist Mono, ui-monospace, SFMono-Regular, monospace"
    fontSize: "10px"
    letterSpacing: "0.05em"
    textTransform: "uppercase"
  meta:
    fontFamily: "Geist Mono"
    fontSize: "11px"
  mono:
    fontFamily: "Geist Mono"
    fontSize: "12px"
rounded:
  chip: "4px"
  control: "6px"
  frame: "8px"
  dialog: "12px"
  pill: "9999px"
spacing:
  content-padding: "20px (28px di sm ke atas)"
  block-gap: "28px"
  view-gap: "20px"
  cell-padding: "16px"
  landing-container: "1152px"
  login-card: "384px"
  dialog-width: "512px"
  sidebar: "224px"
  header: "52px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-ink}"
    rounded: "{rounded.control}"
    padding: "6px 12px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "#e4e4e7"
    border: "1px solid {colors.line-firm}"
    rounded: "{rounded.control}"
  button-light:
    backgroundColor: "{colors.cta-light}"
    textColor: "{colors.primary-ink}"
    rounded: "{rounded.control}"
  input:
    backgroundColor: "#18181bb3"
    textColor: "{colors.ink}"
    border: "1px solid {colors.line-firm}"
    rounded: "{rounded.control}"
  nav-item-active:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    border: "1px solid {colors.line-firm}"
    rounded: "{rounded.control}"
---

# Design System: R2 Hub

Sumber kebenaran gaya ini adalah `index.html` di akar repo. Bila keduanya berbeda, `index.html` yang benar.

## Overview

**Creative North Star: "Workbench presisi"**

Antarmuka gelap bergaya konsol teknis untuk satu gateway S3 yang menyatukan banyak akun R2. Struktur dibuat dengan garis tipis (hairline), bukan kartu bertumpuk, bayangan, atau cahaya. Teks utama berfont sans; semua nilai teknis (endpoint, bucket, key, angka, status) berfont mono.

**Key Characteristics:**
- Kanvas `#09090b` dengan skala zinc untuk permukaan, garis, dan teks.
- Satu aksen: orange (`#f97316`). Hijau, kuning, dan merah hanya untuk status.
- Plus Jakarta Sans untuk teks, Geist Mono untuk data, label, dan metadata.
- Pemisah berupa garis 1px `zinc-800` dengan opasitas 70–90%, termasuk pada grid metrik dan pilar arsitektur.
- Radius kecil dan seragam: kontrol 6px, bingkai 8px, dialog 12px.
- Tiga halaman: Landing, Login, dan Workbench (aplikasi).

## Colors

| Peran | Nilai |
|---|---|
| Kanvas, header, sidebar | `#09090b` (zinc-950) |
| Permukaan, tombol sekunder, item nav aktif | `#18181b` (zinc-900), sering 25–90% |
| Garis | `#27272a` (zinc-800), 70–90% untuk hairline |
| Garis tegas (toast, hover bingkai) | `#3f3f46` (zinc-700) |
| Teks utama / judul | `#f4f4f5` (zinc-100) / `#fafafa` (zinc-50) |
| Teks sekunder | `#a1a1aa` (zinc-400) |
| Teks tersier, label | `#71717a` (zinc-500) |
| Aksen | `#f97316` (orange-500), hover `#fb923c` (orange-400) |
| Status | hijau `#34d399`, kuning `#fbbf24`, merah `#fb7185` |

Orange menandai tindakan utama, ikon nav aktif, angka/label penekanan (`01 / SINGLE ENDPOINT`), dan logo. Tombol aksen memakai teks `zinc-950`. Seleksi teks berwarna orange 30% dengan teks `orange-200`. Hijau dipakai terbanyak: titik status, label "aktif", dan teks nilai sehat. Kuning dan merah dipakai jarang, untuk peringatan dan galat.

## Typography

- **Hero landing:** 30px (mobile) / 48px, bold, rapat (`tracking-tight`), line-height 1,12. Frasa kunci diberi warna orange.
- **Judul section:** 20px semibold. **Judul halaman app:** 16px (18px di `sm`) semibold. **Judul dialog dan pilar:** 14px semibold.
- **Body:** 12px (`text-xs`) adalah ukuran dominan di seluruh app; paragraf hero 14–16px, longgar (`leading-relaxed`).
- **Meta:** 11px mono untuk status, endpoint, dan keterangan; 10px mono untuk badge dan label grup, kapital dengan letter-spacing lebar.
- **Angka:** gunakan `tabular-nums` agar kolom data sejajar.
- **Mono:** endpoint, nama bucket, path objek, key, kode status HTTP, kolom tabel teknis, dan input formulir.

## Layout

**Landing:** navbar tetap setinggi 64px. Di puncak halaman transparan dan tanpa garis; saat digulir berubah menjadi kaca (blur) dengan garis bawah. Konten di tengah dengan lebar maksimum 1152px dan padding horizontal 20–32px. Urutan bagian: hero (latar grid garis 4rem yang memudar ke bawah dengan mask radial, opasitas 45%), pratinjau workbench berbingkai jendela, pilar arsitektur, bagian SDK, footer.

**Login:** layar penuh dengan tautan "Back to R2 Hub" di atas, kartu 384px di tengah, dan baris legal mono di bawah.

**Workbench:** header 52px di atas; sidebar 224px di kiri; konten utama bergulir sendiri dengan padding 20px (28px di `sm`) dan jarak antar blok 28px. Satu view tampil sekali (Overview, Buckets, Accounts, Credentials, Playground). Halaman Settings memakai sub-sidebar 224px (menjadi baris horizontal yang bisa digulir di mobile). Di bawah `md` sidebar menjadi drawer dengan backdrop; di desktop sidebar bisa ditutup lewat tombol di header.

**Strip metrik:** empat sel dalam satu bingkai 8px berlatar `zinc-900/25`, dipisah garis tipis (vertikal di `sm` ke atas, horizontal di mobile). Bukan empat kartu terpisah.

## Elevation & Depth

Tidak ada bayangan di permukaan biasa. Pemisahan hanya lewat garis 1px dan beda tingkat zinc. Efek yang ada:
- Blur kaca pada navbar landing saat digulir.
- Dialog: backdrop `black/75` + blur, panel `zinc-950` bergaris `zinc-800`, `shadow-2xl`.
- Toast: `shadow-xl` pada panel `zinc-900` bergaris `zinc-700`.
- Bingkai pratinjau landing: hanya garis tipis, tanpa cahaya.

## Shapes

Chip kecil 4px; tombol, input, item nav, dan baris kode 6px (`rounded-md`, paling dominan); bingkai tabel dan strip metrik 8px; dialog 12px; titik status dan progress bar penuh bulat.

## Components

- **Tombol aksen:** latar orange, teks `zinc-950`, semibold, 12px, `px-3 py-1.5` (`px-4 py-2.5` pada CTA landing); hover ke orange yang lebih terang.
- **Tombol sekunder:** latar `zinc-900`, garis `zinc-800`, teks `zinc-200`, hover `zinc-800`.
- **Tombol terang:** latar `zinc-100`, teks `zinc-950`, dipakai untuk CTA di navbar landing.
- **Tombol aksen lembut:** latar `orange-500/10`, garis `orange-500/30`, teks `orange-400`.
- **Tautan nav landing:** 12px medium, `zinc-400`, hover `zinc-100`.
- **Item nav sidebar:** ikon 14px (stroke 1,8) + label 12px medium. Aktif: latar `zinc-900`, garis `zinc-800`, ikon orange. Tidak aktif: `zinc-400`, hover `zinc-900/50`. Label grup: 10px mono kapital `zinc-500`.
- **Input:** latar `zinc-900/70`, garis `zinc-800`, fokus garis `orange-500/60` tanpa outline, 12px mono.
- **Tabel:** 12px, `border-collapse`, `thead` dengan `py-2.5 px-4` medium, baris hover `zinc-900/40`.
- **Baris kode / endpoint:** latar `zinc-950`, garis `zinc-800`, 6px, mono 12px, dengan tombol salin di ujung kanan; endpoint di header memakai `select-all`.
- **Badge:** mono 10px, garis `zinc-800`, radius 4px; versi hijau memakai `emerald-500/10` dan garis `emerald-500/20`.
- **Titik status:** 6–8px bulat, hijau untuk aktif.
- **Progress / kuota:** track `zinc-800` setinggi 4–6px, bulat penuh; segmen bertumpuk per akun dengan jarak 2px (orange, kuning, hijau).
- **Dialog:** panel 512px, kepala berpadding `px-5 py-3.5` dengan titik orange 8px dan judul 14px, garis bawah tipis, isi `p-5 space-y-4`.
- **Toast:** kanan-bawah, mono 12px, naik dari bawah dengan transisi 200ms, tanpa menangkap pointer.
- **Scrollbar:** 5–6px, jejak transparan, thumb `zinc-800` (hover `zinc-700`), bulat penuh.
- **Pratinjau jendela (landing):** bingkai 8px dengan bilah judul 40px berisi tiga titik zinc dan judul mono.

## Do's and Don'ts

- Do bangun struktur dengan garis tipis dan pembagi (`divide-*`), bukan kartu bertumpuk.
- Do pakai font mono untuk setiap nilai teknis dan sans untuk teks biasa.
- Do beri `aria-label` dan `title` pada tombol ikon, seperti tombol sidebar di header.
- Do pertahankan orange sebagai satu-satunya aksen; hijau, kuning, dan merah hanya untuk status.
- Don't tambahkan cahaya, gradien dekoratif, atau bayangan pada permukaan biasa.
- Don't pakai radius di luar skala 4 / 6 / 8 / 12 px dan bulat penuh.
- Don't bungkus tiap metrik dalam kartu sendiri; gabungkan dalam satu bingkai berpembagi.
