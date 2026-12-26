import { getContentType } from "zapo-js";
import fs from "fs";
import os from "os";
import chalk from "chalk";
import { performance } from "perf_hooks";
import {
  cloneMessagePreserveBytes,
  formatp,
  matchesAnyJid,
  normalizeMessageContent,
  runtime,
} from "./lib/myfunc.js";
import { loadSettings, updateSettings } from "./lib/settings.js";

const speed = () => performance.now();

const MAX_INSPECT_CACHE = 1000;
const inspectMessageCache = (globalThis.__zeldrisInspectCache ??= new Map());

// Ubah nilai protobuf/buffer menjadi JSON agar terbaca rapi di .inspect
const normalizeInspectValue = (value, active = new WeakSet()) => {
  if (value === null || value === undefined) return value;
  if (typeof value === "bigint") return value.toString();
  if (Buffer.isBuffer(value)) return value.toString("base64");
  if (value instanceof Uint8Array) return Buffer.from(value).toString("base64");
  if (value instanceof ArrayBuffer) return Buffer.from(value).toString("base64");
  if (value instanceof Date) return value.toISOString();
  if (
    typeof value === "object" &&
    typeof value.low === "number" &&
    typeof value.high === "number" &&
    typeof value.unsigned === "boolean" &&
    typeof value.toString === "function"
  ) {
    return value.toString();
  }
  if (typeof value === "object") {
    if (active.has(value)) return "[Circular]";
    active.add(value);
    try {
      if (Array.isArray(value)) {
        return value.map((item) => normalizeInspectValue(item, active));
      }
      const result = {};
      for (const [key, item] of Object.entries(value)) {
        if (typeof item === "function") continue;
        result[key] = normalizeInspectValue(item, active);
      }
      return result;
    } finally {
      active.delete(value);
    }
  }
  return value;
};

const inspectToJson = (value) =>
  JSON.stringify(normalizeInspectValue(value), null, 2);

const getInspectContextInfo = (message) => {
  let current = message;
  for (let i = 0; current && i < 6; i++) {
    for (const type of [
      "extendedTextMessage",
      "imageMessage",
      "videoMessage",
      "documentMessage",
      "audioMessage",
      "stickerMessage",
      "ptvMessage",
    ]) {
      const info = current[type]?.contextInfo;
      if (info) return info;
    }
    current =
      current.ephemeralMessage?.message ??
      current.viewOnceMessage?.message ??
      current.viewOnceMessageV2?.message ??
      current.viewOnceMessageV2Extension?.message ??
      current.documentWithCaptionMessage?.message ??
      current.editedMessage?.message;
  }
  return undefined;
};

const cacheInspectEvent = (rawEvent) => {
  const remoteJid = rawEvent?.key?.remoteJid;
  const messageId = rawEvent?.key?.id;
  if (!remoteJid || !messageId) return;
  try {
    const cacheKey = `${remoteJid}:${messageId}`;
    if (inspectMessageCache.has(cacheKey)) {
      inspectMessageCache.delete(cacheKey);
    }
    inspectMessageCache.set(cacheKey, inspectToJson(rawEvent));
    if (inspectMessageCache.size > MAX_INSPECT_CACHE) {
      const oldest = inspectMessageCache.keys().next().value;
      if (oldest) inspectMessageCache.delete(oldest);
    }
  } catch {}
};

export default async function zeldris(
  conn,
  m,
  chatUpdate,
  store,
  client = conn?.client
) {
  try {
    const cmd = m.body || m.text || "";
    const prefixMatch = cmd.match(/^[!?#/.,]/);
    const prefix = prefixMatch ? prefixMatch[0] : "/";
    const isCmd = cmd.startsWith(prefix);
    const body = isCmd ? cmd : "";
    const budy = typeof m.text === "string" ? m.text : "";

    const withoutPrefix = body.slice(prefix.length).trim();
    const parts = withoutPrefix ? withoutPrefix.split(/ +/) : [];
    const codod = parts.shift() || "";
    const command = codod.toLowerCase();
    const args = parts;
    const rawQuery = args.join(" ").trim();

    const pushname = m.pushName || "No Name";
    const botNumber = conn.decodeJid(conn.user?.id || "");
    const botLid = conn.decodeJid(conn.user?.lid || "");

    let senderAlt = m.senderAlt || "";
    if (
      !senderAlt &&
      m.sender?.endsWith("@lid") &&
      typeof conn.resolvePnForLid === "function"
    ) {
      const resolvedPn = await conn
        .resolvePnForLid(m.sender)
        .catch(() => "");
      if (resolvedPn) senderAlt = conn.decodeJid(resolvedPn);
    }

    const ownerJids = [
      botNumber,
      botLid,
      ...global.owner.map((v) =>
        v.includes("@")
          ? conn.decodeJid(v)
          : `${v.replace(/[^0-9]/g, "")}@s.whatsapp.net`
      ),
    ];
    const isCreator =
      Boolean(m.fromMe) || matchesAnyJid(ownerJids, m.sender, senderAlt);

    const inspectSourceEvent =
      chatUpdate && typeof chatUpdate === "object" ? chatUpdate : m;
    cacheInspectEvent(inspectSourceEvent);

    const settings = loadSettings();
    global.pub = settings.public;

    const isRealMessage =
      Boolean(m.message) &&
      !m.message?.protocolMessage &&
      !m.message?.reactionMessage &&
      !m.chat?.endsWith("@newsletter") &&
      m.chat !== "status@broadcast";

    if (settings.autoread && isRealMessage && !m.fromMe && m.key?.id) {
      conn.readMessages([m]).catch(() => {});
    }

    if (!global.pub && !isCreator) return;

    const quoted = m.quoted ? m.quoted : m;
    const groupMetadata = m.isGroup
      ? await conn.groupMetadata(m.chat).catch(() => null)
      : null;
    const groupName = m.isGroup ? groupMetadata?.subject || "" : "";
    const participants = m.isGroup ? groupMetadata?.participants || [] : [];

    if (m.message && isCmd) {
      console.log(
        chalk.black(chalk.bgWhite("[ PESAN ]")),
        chalk.black(chalk.bgGreen(new Date())),
        chalk.black(chalk.bgBlue(budy || m.mtype)) +
          "\n" +
          chalk.magenta("From"),
        chalk.green(pushname),
        chalk.yellow(m.sender) + "\n" + chalk.blueBright("=> Di"),
        chalk.green(m.isGroup ? groupName || pushname : "Private Chat", m.chat)
      );
    }

    // Router perintah bot
    switch (command) {
      case "menu":
      case "help": {
        const menuText = `*Zeldris Base Bot Menu*

*Status Aktif:*
- Mode: *${settings.public ? "Public" : "Self (Owner Only)"}*
- Auto-Read: *${settings.autoread ? "ON" : "OFF"}*

*Kontrol & Mode (Owner)*
- *${prefix}self* — Ubah bot ke mode Self (hanya Owner)
- *${prefix}public* — Izinkan semua user memakai bot
- *${prefix}autoread on/off* — Aktif/nonaktifkan centang biru otomatis
- *${prefix}inspect* — Lihat struktur JSON mentah pesan / reply

*Grup (Owner)*
- *${prefix}hidetag <teks>* — Mention semua member secara tersembunyi
- *${prefix}totag* — Reply pesan/media untuk tag semua member
- *${prefix}listgroup* — Lihat daftar grup beserta ID

*Utilitas Umum*
- *${prefix}s* / *${prefix}sticker* / *${prefix}sgif* — Ubah gambar/video (maks 10d) jadi stiker
- *${prefix}ping* / *${prefix}botstatus* — Info kecepatan & status server`;
        const thumb = fs.existsSync("./image/pem.jpg")
          ? fs.readFileSync("./image/pem.jpg")
          : null;
        await conn.linkUp(
          m.chat,
          menuText,
          "https://www.instagram.com/bayulucent_",
          thumb,
          "Zeldris Base Bot",
          "This is chat from bot, not human!",
          [],
          m
        );
        break;
      }

      case "self": {
        if (!isCreator) return;
        const next = updateSettings({ public: false });
        global.pub = next.public;
        await m.reply(
          "Bot diubah ke mode *SELF* (persisten). Hanya Owner yang dapat mengakses perintah."
        );
        break;
      }

      case "public": {
        if (!isCreator) return;
        const next = updateSettings({ public: true });
        global.pub = next.public;
        await m.reply(
          "Bot diubah ke mode *PUBLIC* (persisten). Semua chat dapat mengakses fitur umum."
        );
        break;
      }

      case "autoread": {
        if (!isCreator) return;
        const opt = rawQuery.toLowerCase();
        if (opt === "on" || opt === "true" || opt === "1") {
          updateSettings({ autoread: true });
          await m.reply(
            "*Auto-Read* diaktifkan (*ON*). Pesan masuk akan otomatis terbaca (centang biru)."
          );
        } else if (opt === "off" || opt === "false" || opt === "0") {
          updateSettings({ autoread: false });
          await m.reply(
            "*Auto-Read* dinonaktifkan (*OFF*). Mode silent read aktif."
          );
        } else {
          await m.reply(
            `Status *Auto-Read*: *${settings.autoread ? "ON" : "OFF"}*\n\nGunakan:\n- *${prefix}autoread on*\n- *${prefix}autoread off*`
          );
        }
        break;
      }

      case "sticker":
      case "s":
      case "stickergif":
      case "sgif": {
        const mime = (quoted.msg || quoted).mimetype || "";
        if (/image/.test(mime)) {
          const media = await quoted.download();
          const encmedia = await conn.sendImageAsSticker(m.chat, media, m, {
            packname: global.packname,
            author: global.author,
          });
          if (typeof encmedia === "string" && fs.existsSync(encmedia)) {
            fs.unlinkSync(encmedia);
          }
        } else if (/video/.test(mime)) {
          if ((quoted.msg || quoted).seconds > 11) {
            return m.reply("Maksimal 10 detik!");
          }
          const media = await quoted.download();
          const encmedia = await conn.sendVideoAsSticker(m.chat, media, m, {
            packname: global.packname,
            author: global.author,
          });
          if (typeof encmedia === "string" && fs.existsSync(encmedia)) {
            fs.unlinkSync(encmedia);
          }
        } else {
          await m.reply(
            `Balas Video/Image Dengan Caption ${prefix + command}`
          );
        }
        break;
      }

      case "hidetag": {
        if (!isCreator) return;
        if (!m.isGroup) {
          return m.reply("Perintah ini hanya bisa digunakan di dalam grup.");
        }
        const textag = args.join(" ");
        await conn.sendMessage(
          m.chat,
          {
            text: textag || "",
            mentions: participants.map((a) => a.id),
          },
          { quoted: m }
        );
        break;
      }

      case "totag": {
        if (!isCreator) return;
        if (!m.isGroup) {
          return m.reply("Perintah ini hanya bisa digunakan di dalam grup.");
        }
        if (!m.quoted) {
          return m.reply("Reply pesan yang ingin di-totag.");
        }
        const mentionList = participants.map((a) => a.id);
        if (
          quoted.mtype === "conversation" ||
          quoted.mtype === "extendedTextMessage"
        ) {
          await conn.sendMessage(
            m.chat,
            {
              text: quoted.text,
              mentions: mentionList,
              contextInfo: { forwardingScore: 5, isForwarded: true },
            },
            { quoted: m }
          );
        } else {
          const _msg = cloneMessagePreserveBytes(quoted.fakeObj.message);
          const normalized = normalizeMessageContent(_msg) || _msg;
          const innerType =
            getContentType(normalized) || Object.keys(normalized)[0];
          const targetPayload = innerType
            ? { [innerType]: cloneMessagePreserveBytes(normalized[innerType]) }
            : normalized;
          if (
            targetPayload[innerType] &&
            typeof targetPayload[innerType] === "object"
          ) {
            targetPayload[innerType].contextInfo = {
              ...(targetPayload[innerType].contextInfo || {}),
              mentionedJid: mentionList,
            };
          }
          await client.message.send(m.chat, targetPayload, {
            mentions: mentionList,
          });
        }
        break;
      }

      case "listgroup": {
        if (!isCreator) return;
        const getGroups = await conn.groupFetchAllParticipating();
        const groups = Object.values(getGroups);
        const teks = `Total Grup: ${groups.length}\n\n${groups
          .map((g) => `Nama: ${g.subject}\nID: ${g.id}`)
          .join("\n\n")}`;
        await m.reply(teks);
        break;
      }

      case "inspect": {
        if (!isCreator) return;
        const remoteJid = inspectSourceEvent?.key?.remoteJid || m.chat;
        if (!remoteJid) return;
        const info = getInspectContextInfo(
          inspectSourceEvent?.message || m.message
        );
        const stanzaId = info?.stanzaId;
        const quotedMessage = info?.quotedMessage;
        let rawMessage;
        if (stanzaId && quotedMessage) {
          rawMessage = inspectMessageCache.get(`${remoteJid}:${stanzaId}`);
          if (!rawMessage && global.store?.loadMessage) {
            const stored = await global.store
              .loadMessage(remoteJid, stanzaId)
              .catch(() => null);
            if (stored) {
              rawMessage = inspectToJson(stored);
            }
          }
          if (!rawMessage) {
            rawMessage = inspectToJson(quotedMessage);
          }
        } else {
          rawMessage = inspectToJson(inspectSourceEvent);
        }
        await (client?.message?.send
          ? client.message.send(remoteJid, rawMessage)
          : conn.sendMessage(remoteJid, { text: rawMessage }));
        break;
      }

      case "ping":
      case "botstatus": {
        const timestamp = speed();
        const latensi = speed() - timestamp;
        const used = process.memoryUsage();
        const cpus = os.cpus().map((cpu) => {
          cpu.total = Object.keys(cpu.times).reduce(
            (last, type) => last + cpu.times[type],
            0
          );
          return cpu;
        });
        const cpu = cpus[0];

        const respon = `
*Zeldris Bot Status*
- *Kecepatan*: ${latensi.toFixed(4)} ms
- *Runtime*: ${runtime(process.uptime())}

*Server Info*
- *RAM*: ${formatp(os.totalmem() - os.freemem())} / ${formatp(os.totalmem())}
- *CPU*: ${cpu ? `${cpu.model.trim()} (${cpu.speed} MHz)` : "Unknown"}
- *Memory Usage*: ${formatp(used.rss)}

*Node.js Version*: ${process.version}
        `.trim();

        await m.reply(respon);
        break;
      }

      // Tambahkan case command baru Anda di bawah ini!
      default:
    }
  } catch (err) {
    console.log(err);
  }
}
