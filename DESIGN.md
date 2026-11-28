---
name: R2 Hub
description: Ruang kerja kreatif untuk bucket dan file.
colors:
  canvas: "#faf6ef"
  sidebar: "#f1e9df"
  surface: "#fffdf9"
  sunken: "#f7f0e5"
  line: "#e7dbcb"
  line-soft: "#f1e8da"
  line-firm: "#e2d5c4"
  ink: "#2e2a26"
  ink-2: "#6b5b4d"
  ink-3: "#7a6b59"
  primary: "#a24e3c"
  primary-hover: "#873e2e"
  primary-ink: "#fff8f2"
  accent-soft: "#f6ded2"
  accent-soft-line: "#efc9b9"
  sage: "#e4ebcf"
  sage-ink: "#55682f"
  rose: "#efd9dd"
  rose-ink: "#8b5261"
  mint: "#d9e7e2"
  mint-ink: "#3f7069"
  amber: "#f5e3c4"
  amber-ink: "#7a5a1c"
  code-bg: "#2e2a26"
typography:
  display:
    fontFamily: "Nunito, sans-serif"
    fontSize: "28px"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "-0.03em"
  title:
    fontFamily: "Nunito, sans-serif"
    fontSize: "17px"
    fontWeight: 800
    lineHeight: 1.3
    letterSpacing: "-0.02em"
  body:
    fontFamily: "Nunito, sans-serif"
    fontSize: "13px"
    lineHeight: 1.5
  small:
    fontFamily: "Nunito, sans-serif"
    fontSize: "12px"
    lineHeight: 1.5
  label:
    fontFamily: "Nunito, sans-serif"
    fontSize: "11px"
    fontWeight: 800
    letterSpacing: "0.08em"
  mono:
    fontFamily: "ui-monospace, 'SF Mono', 'Cascadia Mono', 'Roboto Mono', monospace"
    fontSize: "12px"
rounded:
  small: "8px"
  chip: "9px"
  input: "10px"
  control: "11px"
  panel: "16px"
  dialog: "18px"
spacing:
  gap: "20px"
  card-padding: "18px"
  panel-padding: "20px"
  content-padding: "30px 40px 32px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-ink}"
    rounded: "{rounded.control}"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-2}"
    border: "1px solid {colors.line}"
    rounded: "{rounded.control}"
    height: "38px"
  card-bucket:
    backgroundColor: "{colors.surface}"
    border: "1px solid {colors.line}"
    rounded: "{rounded.panel}"
    padding: "{spacing.card-padding}"
  chip-permission:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.primary-hover}"
    rounded: "{rounded.chip}"
---

# Design System: R2 Hub

## Overview

**Creative North Star: "Ruang kerja kreatif"**

Ruang kerja operasional yang hangat dan tenang. Sidebar menjadi tempat berpindah bucket; satu bucket dibuka sebagai halaman penuh dengan tab File, Ringkasan, S3, dan Pengaturan, sehingga file explorer tidak lagi berbagi layar dengan metrik dan kunci akses.

**Key Characteristics:**
- Kertas hangat (`#faf6ef`) dengan aksen terakota dan pastel lembut.
- Tipografi Nunito lokal (400/600/700/800) dengan judul rapat ber-letter-spacing negatif.
- Ikon SVG garis 1,7px, setiap tombol ikon punya aria-label dan tooltip.
- Tiga permukaan saja: kanvas, panel `#fffdf9`, dan track `#f7f0e5`.
- Satu resep elevasi: `0 8px 22px #2e2a2610` untuk menu dan kartu mengambang; `0 24px 80px #2e2a2626` khusus dialog.

## Colors

Kanvas dan sidebar memakai netral hangat. Terakota menandai tindakan utama dan tab aktif. Peach, sage, rose, dan mint membedakan bucket berdasarkan urutan koneksi, bukan status atau kesehatan bucket. Sage dipakai untuk progres upload dan ambang kapasitas. Teks sekunder memakai `#6b5b4d` dan `#7a6b59` agar tetap ≥4,5:1 di atas semua permukaan.

## Typography

Nunito 800 untuk judul halaman (28px, letter-spacing -3%), nama bucket kartu (17px), dan angka statistik (26px). Label kecil memakai 11px kapital dengan letter-spacing 0.08em. Slug bucket, endpoint, dan access key memakai monospace 12px. Body 13–14px.

## Layout

Sidebar desktop 248px bersifat sticky setinggi viewport; bagian atas berisi brand, chip workspace, dan navigasi, bagian bawah berisi tombol hubungkan dan baris pengguna. Konten utama memakai padding 30px 40px 32px dengan jarak antar blok 20px; Anggota tim memakai lebar konten yang sama dengan halaman bucket. Formulir Akun dibatasi hingga 780px dan diletakkan di tengah. Kartu bucket mengalir pada `minmax(280px, 1fr)`. Di bawah 900px sidebar berubah menjadi header ringkas, tabel menyembunyikan kolom tanggal, dan tab bisa digulir horizontal. Layout tidak pernah memakai posisi absolut.

## Elevation & Depth

Pemisahan dibuat dengan warna dan garis 1px, bukan bayangan tebal. Dialog memakai scrim `#2e2a2652` dan bayangan besar; kartu bucket bergerak -2px saat hover dengan warna border mengikuti nada bucket.

## Shapes

Kontrol 10–11px, chip 7–9px, panel/kartu 16px, dialog 18px. Permukaan dalam (input, track) selalu lebih gelap dari panel di atasnya.

## Components

Sidebar berisi navigasi, pintasan bucket dengan tone dot, tombol hubungkan, dan akun. Kartu bucket membuka halaman bucket. Tab memakai track `#f7f0e5` dengan tombol aktif berpermukaan `#fffdf9`. Tabel file memakai baris 56px, tile 30px per jenis file, dan menu aksi per baris (unduh, tautan 15 menit, hapus). Upload berjalan memakai kartu sage dengan progress bar dan tombol Batalkan. Dialog memakai elemen `dialog` native (fokus terperangkap, Escape menutup). Kontrol sentuh minimal 34px, tombol utama 40–44px.

## Do's and Don'ts

- Do gunakan label aksesibel untuk setiap tombol ikon.
- Do bedakan warna koleksi dari status koneksi.
- Do pertahankan satu aksen terakota; warna lain hanya untuk kategori.
- Don't tampilkan metrik atau fitur roadmap sebagai fitur aktif.
- Don't menambahkan navigasi yang belum punya tujuan atau perilaku.
- Don't menambahkan bayangan baru atau radius baru di luar token di atas.
