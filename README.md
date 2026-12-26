# Zeldris Base Bot (`zapo-js`)

<p align="center">
  <strong>WhatsApp Multi-Device Base Bot built with <code>zapo-js</code> + SQLite Store &amp; ESM Hot-Reload</strong>
</p>

<p align="center">
  <a href="#-bahasa-indonesia">Bahasa Indonesia</a> •
  <a href="#-english">English</a>
</p>

---

## 🇮🇩 Bahasa Indonesia

**Zeldris-bot406** adalah repositori **base bot WhatsApp Multi-Device** berbasis [`zapo-js`](https://github.com/vinikjkkj/zapo) dan `@zapo-js/store-sqlite` yang sudah dilengkapi lapisan kompatibilitas pesan (`conn` & `m`), penyimpanan sesi SQLite, dukungan Pairing Code maupun QR Code, serta *hot-reload* otomatis untuk memudahkan Anda mengembangkan fitur bot sendiri dari nol.

### Daftar Isi (ID)
- [Fitur Bawaan](#fitur-bawaan)
- [Struktur Proyek](#struktur-proyek)
- [Konfigurasi Awal](#konfigurasi-awal)
- [Memahami Cara Kerja Kode](#memahami-cara-kerja-kode)
- [Tutorial Menambahkan Fitur Baru](#tutorial-menambahkan-fitur-baru)
- [Panduan Deploy Berbagai Platform](#panduan-deploy-berbagai-platform)
- [Troubleshooting Umum](#troubleshooting-umum)

---

### Fitur Bawaan

| Command | Alias | Akses | Deskripsi |
| :--- | :--- | :--- | :--- |
| `.menu` | `.help` | Owner (`Public` -> Semua) | Menampilkan kartu menu interaktif & status mode bot aktif |
| `.self` | - | Owner | Mengubah bot ke mode **Self** (hanya Owner yang dapat memakai command, tersimpan permanen) |
| `.public` | - | Owner | Mengubah bot ke mode **Public** (pengguna lain dapat memakai fitur umum seperti `.menu`, `.s`, `.ping`) |
| `.autoread on/off` | - | Owner | Mengaktifkan atau mematikan centang biru otomatis saat ada pesan masuk |
| `.ping` | `.botstatus` | Owner (`Public` -> Semua) | Menampilkan kecepatan respon, uptime, pemakaian RAM, CPU, dan versi Node.js |
| `.s` | `.sticker`, `.sgif`, `.stickergif` | Owner (`Public` -> Semua) | Mengubah gambar atau video (maksimal 10 detik) menjadi stiker WebP dengan EXIF |
| `.hidetag <teks>` | - | Owner (Grup) | Mengirim pesan yang me-mention seluruh anggota grup secara tersembunyi |
| `.totag` | - | Owner (Grup) | Reply pesan teks atau media apa saja untuk di-mention ke seluruh anggota grup |
| `.listgroup` | - | Owner | Menampilkan seluruh daftar grup yang diikuti bot beserta ID grupnya (`@g.us`) |
| `.inspect` | - | Owner | Menampilkan JSON mentah pesan atau pesan yang di-reply (sangat membantu saat debug payload `zapo-js`) |

> Catatan prefix: Secara default bot mendukung `,`, `!`, `.`, `?`, `#`, `/` (`global.prefa` di `index.js`).

---

### Struktur Proyek

```text
Zeldris-bot406/
├── index.js          # Koneksi zapo-js, pairing/QR, SQLite store, wrapper `conn`, & hot-reload
├── zeldris.js        # Handler utama & router perintah (tempat menambahkan fitur baru)
├── lib/
│   ├── myfunc.js     # Serializer `smsg(conn, event)` dan helper utilitas (JID, runtime, formatp, dll.)
│   ├── exif.js       # Konverter gambar/video -> WebP & penyisip metadata EXIF stiker (FFmpeg)
│   └── settings.js   # Pembaca & penulis pengaturan persisten (`lib/settings.json` dibuat otomatis)
├── image/
│   └── pem.jpg       # Gambar banner default untuk kartu interaktif `.menu`
├── Dockerfile        # Setup container Docker siap pakai (Node 24 + FFmpeg + WebP)
├── Procfile          # Konfigurasi worker untuk layanan PaaS (Heroku/Railway/dll.)
├── .gitignore        # Mengabaikan node_modules, utils/zapo (sesi), dan lib/settings.json
└── package.json
```

---

### Konfigurasi Awal

Sebelum menjalankan bot, buka [`index.js`](./index.js) dan sesuaikan bagian berikut:

1. **Nomor Owner & Identitas Bot (`index.js`):**
   ```js
   global.packname = "Zeldris";
   global.author = "Zeldris Bot";
   global.wm = "@bayulucent_...";

   // Ganti 6281234567890 dengan nomor WhatsApp Anda (format 628..., tanpa + atau spasi)
   global.myid = "6281234567890@s.whatsapp.net";
   global.prefa = [",", "!", ".", "?", "#", "/"];
   global.owner = [
     "6281234567890",
     "6281234567890@s.whatsapp.net",
   ];
   ```
   > **Catatan:** Akun WhatsApp yang tertaut langsung sebagai bot (`m.fromMe` / `botNumber` / `botLid`) otomatis dianggap `isCreator` meskipun belum mengganti `global.owner`. Namun agar nomor kedua/pribadi Anda juga bisa mengontrol bot, isi `global.owner`.

2. **Metode Login (`Pairing Code` vs `QR Code`):**
   - **Pairing Code (Default):** `usePairingCode = true`. Saat pertama kali dijalankan, bot akan meminta Anda mengetik nomor WhatsApp di terminal (atau membaca env `WA_PAIRING_NUMBER`), lalu mencetak **8 digit kode pairing**.
   - **QR Code:** Ubah `usePairingCode = false` di `index.js`, maka terminal akan menampilkan QR Code untuk dipindai.

3. **Environment Variables Opsional (`index.js`):**
   - `WA_PAIRING_NUMBER` — Nomor WA untuk pairing otomatis tanpa prompt terminal (bagus untuk VPS/Docker/Panel), contoh: `6281234567890`.
   - `WA_DEVICE_BROWSER`, `WA_DEVICE_PLATFORM`, `WA_DEVICE_OS`, `WA_DEVICE_OS_VERSION` — Kustomisasi nama perangkat tertaut di WhatsApp.

---

### Memahami Cara Kerja Kode

#### 1. Alur Pesan Masuk
1. `zapo-js` (`WaClient`) menerima stanza pesan dari WhatsApp Web dan memicu event `client.on("message", ...)` di [`index.js`](./index.js).
2. `index.js` menyimpan cache pesan sementara (`cacheMessage`) untuk kebutuhan quote/`.totag`/`.inspect`, lalu membungkus event mentah tersebut menggunakan `smsg(conn, workingMsg, sentMessageIds)` dari [`lib/myfunc.js`](./lib/myfunc.js) menjadi objek `m` yang ringkas.
3. Objek `conn` & `m` diteruskan ke fungsi default di [`zeldris.js`](./zeldris.js) (`export default async function zeldris(conn, m, chatUpdate, store, client)`).
4. Perubahan pada `zeldris.js` maupun `lib/myfunc.js` diawasi oleh `watchModule(...)` di `index.js`, sehingga **langsung aktif tanpa perlu mematikan proses bot** (*ESM hot-reload*).

#### 2. Properti Penting pada Objek `m` (`lib/myfunc.js`)

| Properti / Method | Tipe / Fungsi | Kegunaan |
| :--- | :--- | :--- |
| `m.chat` | `string` | JID chat asal (`...@s.whatsapp.net`, `...@lid`, atau `...@g.us` jika grup) |
| `m.sender` | `string` | JID pengirim pesan |
| `m.fromMe` | `boolean` | `true` jika pesan dikirim oleh akun bot sendiri |
| `m.isGroup` | `boolean` | `true` jika pesan berasal dari grup |
| `m.text` / `m.body` | `string` | Isi teks atau caption pesan |
| `m.pushName` | `string` | Nama profil WhatsApp pengirim |
| `m.mentionedJid` | `string[]` | Daftar JID yang di-tag di dalam pesan |
| `m.quoted` | `object \| null` | Objek pesan yang di-reply (punya `.text`, `.mtype`, `.sender`, `.download()`, `.delete()`) |
| `m.reply(teks)` | `Promise` | Membalas cepat ke pengirim dengan meng-quote pesan `m` |
| `m.download()` | `Promise<Buffer>` | Mengunduh media pada pesan `m` menjadi `Buffer` |

#### 3. Method Penting pada Objek `conn` (`index.js`)

```js
// Kirim teks biasa (reply ke pesan m)
await conn.sendMessage(m.chat, { text: "Halo!" }, { quoted: m });

// Kirim gambar dari Buffer, file lokal, atau URL
await conn.sendMessage(m.chat, { image: bufferAtauUrl, caption: "Ini gambar" }, { quoted: m });

// Kirim audio / voice note (ptt: true)
await conn.sendMessage(m.chat, { audio: bufferAudio, ptt: true }, { quoted: m });

// Kirim stiker
await conn.sendImageAsSticker(m.chat, bufferGambar, m, { packname: global.packname, author: global.author });

// Kirim kartu interaktif dengan thumbnail & tombol URL (seperti .menu)
await conn.linkUp(m.chat, "Isi pesan", "https://www.instagram.com/bayulucent_", thumbBuffer, "Judul Footer", "Subjudul Footer", [], m);

// Kirim indikator mengetik ("composing" -> "paused")
await conn.sendPresenceUpdate("composing", m.chat);
```

---

### Tutorial Menambahkan Fitur Baru

Buka [`zeldris.js`](./zeldris.js), lalu tambahkan `case` baru tepat di atas baris `default:` di dalam `switch (command)`:

#### Contoh 1: Command Teks Sederhana (`.halo`)
```js
case "halo": {
  await m.reply(`Halo *${pushname}*! Ini respon dari base bot Zeldris.`);
  break;
}
```

#### Contoh 2: Command Khusus Owner (`.cekid`)
```js
case "cekid": {
  if (!isCreator) return m.reply("Khusus Owner!");
  await m.reply(`Chat ID: \`${m.chat}\`\nSender ID: \`${m.sender}\``);
  break;
}
```

#### Contoh 3: Memproses Gambar yang Di-Reply (`.toimg` / ambil buffer gambar)
```js
case "getmedia": {
  const target = m.quoted ? m.quoted : m;
  const mime = (target.msg || target).mimetype || "";
  if (!/image/.test(mime)) return m.reply(`Reply atau kirim gambar dengan caption ${prefix + command}`);

  const buffer = await target.download();
  await conn.sendMessage(
    m.chat,
    { image: buffer, caption: `Berhasil diunduh (${buffer.length} bytes)` },
    { quoted: m }
  );
  break;
}
```

#### Contoh 4: Fitur Khusus Grup + Tag Pengirim (`.rules`)
```js
case "rules": {
  if (!m.isGroup) return m.reply("Perintah ini hanya untuk grup.");
  const teks = `Halo @${m.sender.split("@")[0]}, selamat datang di *${groupName}*!`;
  await conn.sendMessage(m.chat, { text: teks, mentions: [m.sender] }, { quoted: m });
  break;
}
```

#### Contoh 5: Mengirim Kartu Interaktif dengan Tombol Link
```js
case "ig": {
  const thumb = fs.existsSync("./image/pem.jpg") ? fs.readFileSync("./image/pem.jpg") : null;
  await conn.linkUp(
    m.chat,
    "Ikuti Instagram resmi kami untuk update terbaru!",
    "https://www.instagram.com/bayulucent_",
    thumb,
    "Zeldris Base Bot",
    "This is chat from bot, not human!",
    [],
    m
  );
  break;
}
```

---

### Panduan Deploy Berbagai Platform

#### 1. Komputer Lokal (Windows / Linux / macOS)

**Prasyarat:**
- Install **Node.js versi `>= 22.13.0`** dari [nodejs.org](https://nodejs.org/).
- Install **FFmpeg** (wajib untuk stiker `.s`/`.sgif`):
  - **Windows:** `winget install Gyan.FFmpeg` (lalu restart terminal).
  - **Ubuntu/Debian:** `sudo apt update && sudo apt install -y ffmpeg webp`
  - **macOS:** `brew install ffmpeg`

**Langkah-langkah:**
```bash
git clone https://github.com/BAY406/Zeldris-bot406
cd Zeldris-bot406
npm install
npm start
```
Masukkan nomor WhatsApp Anda saat diminta (`Masukan Nomer Whatsapp`), ambil kode pairing 8 digit yang muncul di terminal, lalu tautkan di aplikasi WhatsApp HP Anda (**Perangkat Tertaut → Tautkan Perangkat → Tautkan dengan nomor telepon**).

---

#### 2. Termux (Android)

> Pastikan aplikasi Termux diunduh dari **F-Droid** atau GitHub resmi (bukan Play Store karena sudah usang).

**Langkah-langkah:**
```bash
pkg update && pkg upgrade -y
pkg install -y nodejs git ffmpeg libwebp
node -v
```
*(Pastikan `node -v` minimal `v22.13.0`. Jika repository Termux Anda memakai versi Node lama, gunakan `proot-distro` Ubuntu di bawah ini).*

```bash
git clone https://github.com/BAY406/Zeldris-bot406
cd Zeldris-bot406
npm install
npm start
```

**Jika butuh Ubuntu via `proot-distro` di Termux:**
```bash
pkg install -y proot-distro
proot-distro install ubuntu
proot-distro login ubuntu
# Di dalam Ubuntu:
apt update && apt install -y curl git ffmpeg webp
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs
git clone https://github.com/BAY406/Zeldris-bot406 && cd Zeldris-bot406 && npm install && npm start
```

---

#### 3. VPS Ubuntu / Debian (PM2 — Tetap Hidup 24 Jam)

**1. Setup Server & Node.js 22+:**
```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl git ffmpeg webp
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v
```

**2. Clone & Install Bot:**
```bash
git clone https://github.com/BAY406/Zeldris-bot406
cd Zeldris-bot406
npm install --omit=dev
```

**3. Pairing Pertama Kali:**
```bash
WA_PAIRING_NUMBER=628xxxxxxxxxx npm start
```
*(Atau jalankan `npm start` lalu ketik nomor Anda).* Setelah muncul `[ Start ] Successfully connected to zeldris-bot406`, tekan `Ctrl + C` untuk beralih ke PM2.

**4. Jalankan 24/7 dengan PM2:**
```bash
sudo npm install -g pm2
pm2 start index.js --name zeldris
pm2 save
pm2 startup
```
*(Jalankan perintah `sudo env ...` yang dicetak oleh `pm2 startup` agar bot otomatis hidup kembali jika VPS restart).*
Perintah berguna PM2:
- `pm2 logs zeldris` — Lihat log secara live
- `pm2 restart zeldris` — Restart bot
- `pm2 stop zeldris` — Hentikan bot

---

#### 4. Docker

Repo ini sudah menyediakan [`Dockerfile`](./Dockerfile) siap pakai (berbasis `node:24-bookworm-slim` + `ffmpeg` + `webp`).

**1. Build Image:**
```bash
docker build -t zeldris-bot .
```

**2. Jalankan Container dengan Volume Persisten:**
Penting: mount folder `/app/utils` agar file sesi `./utils/zapo/session.sqlite` **tidak hilang** saat container dimatikan atau di-update!

```bash
mkdir -p utils
docker run -d \
  --name zeldris \
  --restart unless-stopped \
  -e WA_PAIRING_NUMBER=628xxxxxxxxxx \
  -v "$(pwd)/utils:/app/utils" \
  zeldris-bot
```

**3. Lihat Pairing Code dari Log Container:**
```bash
docker logs -f zeldris
```
Tunggu hingga `KODE PAIRING ANDA : XXXX-XXXX` muncul, lalu masukkan di WhatsApp HP Anda.

---

#### 5. Panel Hosting / Cloud PaaS (Pterodactyl, Railway, Render, Heroku)

Untuk platform panel yang tidak memiliki terminal input interaktif saat startup:

1. Pilih **Node.js versi 22 atau 24**.
2. Set **Environment Variable**:
   - `WA_PAIRING_NUMBER` = `628xxxxxxxxxx` *(wajib diisi agar bot langsung meminta Pairing Code tanpa menunggu input keyboard)*.
3. **Start Command:** `node index.js` *(atau `npm start`)*.
4. **Penyimpanan Persisten (Wajib pada Cloud/Container):**
   - Pastikan direktori `/app/utils` (atau `./utils`) dipasang ke **Persistent Volume**, karena sesi login disimpan di `./utils/zapo/session.sqlite`. Tanpa volume persisten, setiap redeploy akan mengulang pairing.
5. **Pterodactyl Egg:** Pastikan image/startup menyertakan paket `ffmpeg` dan `libwebp` jika ingin memakai fitur stiker video `.sgif`.

---

### Troubleshooting Umum

- **`SyntaxError` atau fitur `zapo-js` gagal saat start:** Pastikan versi Node.js minimal `>= 22.13.0` (`node -v`).
- **`.s` / `.sgif` error saat mengonversi gambar/video:** Pastikan `ffmpeg` sudah terpasang di sistem dan terbaca di `PATH` (`ffmpeg -version`).
- **`Gagal request code` atau `400 bad-request` saat pairing:** Cek format nomor (`628...`, bukan `+62` atau `08...`), pastikan koneksi stabil, tunggu 1–2 menit lalu hapus folder `./utils/zapo` dan coba ulang.
- **`Connection Replaced`:** Ada sesi lain atau proses `node index.js` lama yang masih berjalan dengan file `session.sqlite` yang sama. Matikan proses lama terlebih dahulu (`pm2 list` / Task Manager).
- **Ingin mengganti nomor WA bot:** Hapus folder `utils/zapo`, lalu jalankan ulang bot untuk pairing dengan nomor baru.

---

## 🇬🇧 English

**Zeldris-bot406** is a clean, extensible **WhatsApp Multi-Device base bot** built on [`zapo-js`](https://github.com/vinikjkkj/zapo) and `@zapo-js/store-sqlite`. It provides a familiar `conn` / `m` compatibility wrapper, SQLite session persistence, Pairing Code & QR authentication, and **ESM hot-reload** so you can customize or build new features immediately without boilerplate setup.

### Table of Contents (EN)
- [Built-in Commands](#built-in-commands)
- [Project Structure](#project-structure)
- [Initial Configuration](#initial-configuration)
- [How the Codebase Works](#how-the-codebase-works)
- [Adding Your Own Features](#adding-your-own-features)
- [Multi-Platform Deployment Guide](#multi-platform-deployment-guide)
- [Troubleshooting](#troubleshooting)

---

### Built-in Commands

| Command | Aliases | Access | Description |
| :--- | :--- | :--- | :--- |
| `.menu` | `.help` | Owner (`Public` -> Everyone) | Sends an interactive card menu with live mode status |
| `.self` | - | Owner | Switches the bot to **Self** mode (Owner-only, persisted on disk) |
| `.public` | - | Owner | Switches the bot to **Public** mode (allows anyone to use general commands) |
| `.autoread on/off` | - | Owner | Toggles automatic read receipts (blue ticks), persisted on disk |
| `.ping` | `.botstatus` | Owner (`Public` -> Everyone) | Shows response latency, uptime, RAM/CPU stats, and Node.js version |
| `.s` | `.sticker`, `.sgif`, `.stickergif` | Owner (`Public` -> Everyone) | Converts an image or short video (max 10s) into a WebP sticker with EXIF |
| `.hidetag <text>` | - | Owner (Group) | Mentions all group members without cluttering visible text |
| `.totag` | - | Owner (Group) | Re-forwards any quoted text/media while tagging every group participant |
| `.listgroup` | - | Owner | Lists all joined groups along with their `@g.us` JIDs |
| `.inspect` | - | Owner | Dumps raw JSON structure of the message or quoted message for `zapo-js` debugging |

> Default supported prefixes: `,`, `!`, `.`, `?`, `#`, `/` (`global.prefa` in `index.js`).

---

### Project Structure

```text
Zeldris-bot406/
├── index.js          # zapo-js connection lifecycle, pairing/QR, SQLite store, `conn` wrapper & watcher
├── zeldris.js        # Main message/command router (add your custom commands here)
├── lib/
│   ├── myfunc.js     # `smsg` message serializer and general helpers (JID tools, runtime, formatp)
│   ├── exif.js       # Image/video -> WebP converter & EXIF sticker packer (FFmpeg)
│   └── settings.js   # Persistent settings store (creates `lib/settings.json` on first run)
├── image/
│   └── pem.jpg       # Default banner thumbnail used by `.menu`
├── Dockerfile        # Production container (Node 24 + FFmpeg + WebP)
├── Procfile          # Process definition for PaaS worker deployments
├── .gitignore        # Excludes node_modules, utils/ (auth session), and lib/settings.json
└── package.json
```

---

### Initial Configuration

1. **Set Owner Numbers & Sticker Metadata in [`index.js`](./index.js):**
   ```js
   global.packname = "Zeldris";
   global.author = "Zeldris Bot";
   global.wm = "@bayulucent_...";

   // Replace 6281234567890 with your WhatsApp phone number (country code first, no +)
   global.myid = "6281234567890@s.whatsapp.net";
   global.prefa = [",", "!", ".", "?", "#", "/"];
   global.owner = [
     "6281234567890",
     "6281234567890@s.whatsapp.net",
   ];
   ```
   > **Note:** The WhatsApp account paired as the bot (`m.fromMe` / `botNumber` / `botLid`) is automatically recognized as `isCreator`. Add secondary/personal numbers to `global.owner` if you want to control the bot from another phone.

2. **Authentication Mode (`Pairing Code` vs `QR Code`):**
   - **Pairing Code (Default):** Keep `usePairingCode = true`. On first run, the CLI asks for your WhatsApp number (or reads `WA_PAIRING_NUMBER`) and prints an 8-digit pairing code.
   - **QR Code:** Set `usePairingCode = false` in `index.js` to print a scannable QR code instead.

3. **Optional Environment Variables (`index.js`):**
   - `WA_PAIRING_NUMBER` — Phone number used automatically for non-interactive headless environments (Docker/PaaS/VPS), e.g. `6281234567890`.
   - `WA_DEVICE_BROWSER`, `WA_DEVICE_PLATFORM`, `WA_DEVICE_OS`, `WA_DEVICE_OS_VERSION` — Customize the linked device label shown in WhatsApp.

---

### How the Codebase Works

#### 1. Incoming Message Pipeline
1. `WaClient` (`zapo-js`) emits `"message"` in [`index.js`](./index.js).
2. `index.js` stores recent messages in a bounded in-memory cache (`cacheMessage`, queried by `global.store.loadMessage` for `.totag` and `.inspect`), then normalizes the event via `smsg(...)` in [`lib/myfunc.js`](./lib/myfunc.js) into `m`.
3. `index.js` invokes `zeldrisHandler(conn, m, event, global.store, client)` from [`zeldris.js`](./zeldris.js).
4. Both `zeldris.js` and `lib/myfunc.js` are watched by `watchModule(...)`, meaning **edits to command logic hot-reload automatically without restarting Node.js**.

#### 2. Key Properties on `m` & Methods on `conn`

- **`m.chat`** (`string`): Origin chat JID (`...@s.whatsapp.net`, `...@lid`, or `...@g.us`).
- **`m.sender`** (`string`): Sender JID (device suffix stripped via `safeDecodeJid`).
- **`m.fromMe`** / **`m.isGroup`** (`boolean`): Ownership and group context flags.
- **`m.text`** / **`m.body`** (`string`): Extracted text or media caption.
- **`m.quoted`**: Normalized quoted message object when replying (`.text`, `.mtype`, `.sender`, `.download()`, `.delete()`).
- **`m.reply(textOrBuffer)`**: Quotes `m` and replies with text or document buffer.
- **`m.download()`**: Downloads the message's encrypted media into a `Buffer`.
- **`conn.sendMessage(jid, content, options)`**: Sends text, `{ image, caption }`, `{ video, caption, ptv, gifPlayback }`, `{ audio, ptt }`, `{ sticker }`, `{ document, fileName, mimetype }`, or `{ delete: key }`.
- **`conn.linkUp(jid, text, url, thumbBuffer, title, body, mentions, quoted)`**: Uploads thumbnail once (cached by SHA-256) and sends an interactive CTA URL card.
- **`conn.sendPresenceUpdate(type, jid)`**: Sends `"composing"`, `"recording"`, `"paused"`, `"available"`, or `"unavailable"`.

---

### Adding Your Own Features

Open [`zeldris.js`](./zeldris.js) and add a new `case` inside `switch (command)` above `default:`:

```js
// 1. Simple reply
case "hello": {
  await m.reply(`Hello *${pushname}*!`);
  break;
}

// 2. Owner-only command
case "myid": {
  if (!isCreator) return m.reply("Owner only!");
  await m.reply(`Chat: ${m.chat}\nSender: ${m.sender}`);
  break;
}

// 3. Re-upload quoted image
case "echoimg": {
  const target = m.quoted ? m.quoted : m;
  const mime = (target.msg || target).mimetype || "";
  if (!/image/.test(mime)) return m.reply(`Reply to an image with ${prefix + command}`);
  const buf = await target.download();
  await conn.sendMessage(m.chat, { image: buf, caption: "Downloaded!" }, { quoted: m });
  break;
}

// 4. Group command mentioning the sender
case "whoami": {
  if (!m.isGroup) return m.reply("Group chat only.");
  await conn.sendMessage(
    m.chat,
    { text: `You are @${m.sender.split("@")[0]} in *${groupName}*`, mentions: [m.sender] },
    { quoted: m }
  );
  break;
}
```

---

### Multi-Platform Deployment Guide

#### 1. Local Machine (Windows / macOS / Linux)
**Requirements:** Node.js `>= 22.13.0` and `ffmpeg` (for `.s` / `.sgif` stickers).

```bash
git clone https://github.com/BAY406/Zeldris-bot406
cd Zeldris-bot406
npm install
npm start
```
Enter your WhatsApp phone number at the prompt (e.g. `6281234567890`) to receive the 8-digit pairing code, then link it in WhatsApp Mobile (**Linked Devices → Link a Device → Link with phone number instead**).

---

#### 2. Android (Termux)
Install **Termux** from F-Droid or GitHub Releases:

```bash
pkg update && pkg upgrade -y
pkg install -y nodejs git ffmpeg libwebp
node -v   # Ensure >= v22.13.0
git clone https://github.com/BAY406/Zeldris-bot406
cd Zeldris-bot406
npm install
npm start
```
If your Termux repository ships an older Node.js version, run inside Ubuntu via `proot-distro`:
```bash
pkg install -y proot-distro
proot-distro install ubuntu
proot-distro login ubuntu
apt update && apt install -y curl git ffmpeg webp
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs
git clone https://github.com/BAY406/Zeldris-bot406 && cd Zeldris-bot406 && npm install && npm start
```

---

#### 3. Ubuntu / Debian VPS (24/7 with PM2)
```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl git ffmpeg webp
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs

git clone https://github.com/BAY406/Zeldris-bot406
cd Zeldris-bot406
npm install --omit=dev

# Initial pairing (press Ctrl+C once connected)
WA_PAIRING_NUMBER=628xxxxxxxxxx npm start

# Run persistently with PM2
sudo npm install -g pm2
pm2 start index.js --name zeldris
pm2 save
pm2 startup
```

---

#### 4. Docker
Use the included [`Dockerfile`](./Dockerfile) and mount `./utils` so your SQLite session (`./utils/zapo/session.sqlite`) persists across container restarts:

```bash
docker build -t zeldris-bot .
mkdir -p utils
docker run -d \
  --name zeldris \
  --restart unless-stopped \
  -e WA_PAIRING_NUMBER=628xxxxxxxxxx \
  -v "$(pwd)/utils:/app/utils" \
  zeldris-bot

docker logs -f zeldris
```

---

#### 5. Cloud PaaS / Hosting Panels (Pterodactyl, Railway, Render, Heroku Worker)
For non-interactive hosting panels:
1. Select **Node.js 22 or 24**.
2. Set environment variable **`WA_PAIRING_NUMBER=628xxxxxxxxxx`** so the bot requests the pairing code immediately and prints it to the startup console log without blocking on `stdin`.
3. Set start command to **`node index.js`** (`npm start`).
4. **Mount persistent storage on `/app/utils` (or `./utils`)** so `session.sqlite` survives redeployments.

---

### Troubleshooting

- **Node version error:** Ensure `node -v` outputs `v22.13.0` or higher.
- **Sticker conversion fails:** Verify `ffmpeg -version` works in your terminal/container.
- **`400 bad-request` or pairing timeout:** Ensure the phone number uses country code digits only (e.g. `6281234567890`), wait 1–2 minutes, delete `utils/zapo`, and retry.
- **`Connection Replaced`:** Another instance is running with the same `session.sqlite`. Stop the duplicate process first.
- **Re-pair a different number:** Delete the `utils/zapo` directory and restart the bot.

---

## Author & License

- Instagram: [@bayulucent_](https://www.instagram.com/bayulucent_)
- License: [MIT](./LICENSE)
