# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Tim yang mengelola bucket Cloudflare R2 dari beberapa akun. Satu deployment menyediakan satu workspace; admin memberi izin baca atau baca-tulis per bucket kepada tim; setiap pengguna punya tim pribadi dan owner tim dapat mengundang orang lain.

## Product Purpose

Satu aplikasi untuk menghubungkan dan mengelola beberapa bucket R2, menjelajah objek, serta mengunggah dan mengunduh file.

## Capabilities and Constraints

SvelteKit di Cloudflare Workers dengan D1. Tersedia koneksi bucket, file manager, multipart upload dengan retry/resume, anggota tim, izin bucket, ringkasan dari pemindaian objek, limit ukuran file, ambang peringatan kapasitas, tautan unduh sementara, dan gateway S3 dengan operasi objek serta multipart yang didokumentasikan di README.md. Grafik Analytics, kuota kapasitas, notifikasi, dan laporan penggunaan tersedia. Pool penyimpanan aktif dan replikasi masih dalam roadmap.

## Brand Commitments

Nama saat ini R2 Hub. Pengguna meminta dashboard yang lucu dan menarik.

## Evidence on Hand

Koneksi bucket dan alur upload awal diuji pada R2 nyata. Fitur tim, resume, pemindaian, limit, dan gateway diverifikasi dengan fixture lokal dan AWS SDK; verifikasi remote masih diperlukan. Rincian status tersedia di ROADMAP.md.

## Product Principles

- Utamakan tindakan file dan bucket yang bisa dilakukan saat ini.
- Bedakan fitur yang tersedia dari rencana.
- Jaga data, kredensial, dan akses pengguna.
