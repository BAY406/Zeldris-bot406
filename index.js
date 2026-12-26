import {
  ConsoleLogger,
  createNoopLogger,
  createStore,
  fetchLatestWaWebVersion,
  getContentType,
  isGroupJid,
  isLidJid,
  isUserJid,
  proto,
  WA_DISCONNECT_REASONS,
  WaClient,
} from "zapo-js";
import { createSqliteStore } from "@zapo-js/store-sqlite";
import fs from "fs";
import crypto from "crypto";
import readline from "readline";
import { fileTypeFromBuffer } from "file-type";
import qrcode from "qrcode-terminal";
import { Jimp, JimpMime } from "jimp";
import {
  imageToWebp,
  videoToWebp,
  writeExifImg,
  writeExifVid,
} from "./lib/exif.js";
import {
  cloneMessagePreserveBytes,
  getBuffer,
  normalizeMessageContent,
  safeDecodeJid,
  smsg,
} from "./lib/myfunc.js";
import { loadSettings } from "./lib/settings.js";

// Konfigurasi awal bot
const usePairingCode = true;
// Kosongkan agar diminta otomatis di terminal saat run pertama, atau isi contoh: "6281234567890"
const defaultPairingNumber = process.env.WA_PAIRING_NUMBER || "";
const SESSION_ID = "default";
const SESSIONS_DB_PATH = "./utils/zapo/session.sqlite";

global.packname = "Zeldris";
global.author = "Zeldris Bot";
global.limitawal = {
  premium: 999999999,
  free: 10,
};
global.nama = "Zeldris Sticker";
global.wm =
  "@bayulucent_\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n\n";
// Ganti nomor dummy di bawah dengan nomor WhatsApp Owner Anda (format 628...)
global.myid = "6281234567890@s.whatsapp.net";
global.prefa = [",", "!", ".", "?", "#", "/"];
global.owner = [
  "6281234567890",
  "6281234567890@s.whatsapp.net",
];
global.premium = [
  "6281234567890",
  "6281234567890@s.whatsapp.net",
];

// Cache pesan sementara untuk reply, .totag, dan .inspect
const MAX_CACHED_MESSAGES = 500;
const messageCache = new Map();
const cacheMessage = (msg) => {
  const remoteJid = msg?.key?.remoteJid;
  const id = msg?.key?.id;
  if (!remoteJid || !id || !msg?.message) return;
  const cacheKey = `${remoteJid}:${id}`;
  if (messageCache.has(cacheKey)) messageCache.delete(cacheKey);
  messageCache.set(cacheKey, msg);
  if (messageCache.size > MAX_CACHED_MESSAGES) {
    const oldest = messageCache.keys().next().value;
    messageCache.delete(oldest);
  }
};

// Simpan ID pesan keluar untuk mencegah loop
const MAX_SENT_IDS = 500;
const sentMessageIds = new Set();
const outboundProtoById = new Map();
const lidToPnMap = new Map();
const pnToLidMap = new Map();

const rememberSentId = (id, targetSet = sentMessageIds) => {
  if (!id) return;
  targetSet.add(id);
  if (targetSet.size > MAX_SENT_IDS) {
    const oldest = targetSet.values().next().value;
    targetSet.delete(oldest);
  }
};

const rememberOutboundProto = (id, message) => {
  if (!id || !message) return;
  if (outboundProtoById.has(id)) outboundProtoById.delete(id);
  outboundProtoById.set(id, message);
  if (outboundProtoById.size > 200) {
    const oldest = outboundProtoById.keys().next().value;
    outboundProtoById.delete(oldest);
  }
};

const rememberLidPnPair = (a, b) => {
  const ua = safeDecodeJid(a);
  const ub = safeDecodeJid(b);
  if (!ua || !ub) return;
  if (isLidJid(ua) && isUserJid(ub)) {
    lidToPnMap.set(ua, ub);
    pnToLidMap.set(ub, ua);
  } else if (isLidJid(ub) && isUserJid(ua)) {
    lidToPnMap.set(ub, ua);
    pnToLidMap.set(ua, ub);
  }
};

let sessionStoresRef = null;

global.store = {
  bind: () => {},
  loadMessage: async (jid, id) => {
    const inMem = messageCache.get(`${jid}:${id}`);
    if (inMem) return inMem;
    if (sessionStoresRef?.messages && id) {
      const rec = await sessionStoresRef.messages.getById(id).catch(() => null);
      if (rec?.messageBytes) {
        try {
          const decoded = proto.Message.decode(rec.messageBytes);
          return {
            key: {
              remoteJid: rec.threadJid || jid,
              id: rec.id,
              fromMe: Boolean(rec.fromMe),
              ...(rec.participantJid ? { participant: rec.participantJid } : {}),
            },
            message: decoded,
            pushName: "",
          };
        } catch {
          return null;
        }
      }
    }
    return null;
  },
};

// Auto-reload saat zeldris.js atau lib/myfunc.js diubah
let zeldrisHandler = (await import("./zeldris.js")).default;
let myfuncSmsg = smsg;

const watchModule = (relPath, onReload) => {
  const absPath = new URL(relPath, import.meta.url);
  fs.watchFile(absPath, { interval: 1000 }, async () => {
    try {
      const mod = await import(`${absPath.href}?update=${Date.now()}`);
      onReload(mod);
      console.log(`Updated ${relPath}`);
    } catch (err) {
      console.error(`Gagal reload ${relPath}:`, err);
    }
  });
};

watchModule("./zeldris.js", (mod) => {
  if (typeof mod.default === "function") {
    zeldrisHandler = mod.default;
  }
});

watchModule("./lib/myfunc.js", (mod) => {
  if (typeof mod.smsg === "function") {
    myfuncSmsg = mod.smsg;
  }
});

const question = (text) => {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) => {
    rl.question(text, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
};

let pairingPhoneNumber = null;
let pairingRequested = false;

const bannerBufferCache = new Map();
const BANNER_CACHE_TTL_MS = 15 * 60 * 1000;

const getBannerMetadata = async (thumbnail) => {
  if (!Buffer.isBuffer(thumbnail)) return null;
  const hash = crypto.createHash("sha256").update(thumbnail).digest("hex");
  const cached = bannerBufferCache.get(hash);
  if (cached && Date.now() - cached.ts < BANNER_CACHE_TTL_MS) {
    return cached;
  }

  let buffer = thumbnail;
  let width = 600;
  let height = 600;
  try {
    const img = await Jimp.read(thumbnail);
    if (img.width < 600) {
      const targetW = 600;
      const targetH = Math.max(
        1,
        Math.round((img.height / img.width) * targetW)
      );
      const resized = img.resize({ w: targetW, h: targetH });
      width = targetW;
      height = targetH;
      buffer = await resized.getBuffer(JimpMime.jpeg);
    } else {
      width = img.width;
      height = img.height;
    }
  } catch {
    buffer = thumbnail;
  }

  const entry = {
    hash,
    buffer,
    width,
    height,
    uploaded: null,
    ts: Date.now(),
  };
  bannerBufferCache.set(hash, entry);
  return entry;
};

const resolveMediaBuffer = async (input) => {
  if (Buffer.isBuffer(input)) return input;
  if (input instanceof Uint8Array) return Buffer.from(input);
  if (typeof input === "string") {
    if (/^data:.*?\/.*?;base64,/i.test(input)) {
      return Buffer.from(input.split(",")[1], "base64");
    }
    if (/^https?:\/\//i.test(input)) {
      const res = await getBuffer(input);
      if (Buffer.isBuffer(res)) return res;
      if (res instanceof Uint8Array || res instanceof ArrayBuffer) {
        return Buffer.from(res);
      }
      throw new Error(`Gagal mengunduh media dari ${input}`);
    }
    if (fs.existsSync(input)) {
      return fs.readFileSync(input);
    }
    throw new Error(`File media tidak ditemukan: ${input}`);
  }
  if (input && typeof input === "object" && input.url) {
    return resolveMediaBuffer(input.url);
  }
  throw new Error("Format media tidak didukung");
};

const detectMimetypeFromBuffer = async (buf, fallback) => {
  try {
    if (Buffer.isBuffer(buf) || buf instanceof Uint8Array) {
      const ft = await fileTypeFromBuffer(buf);
      if (ft?.mime) return ft.mime;
    }
  } catch {}
  return fallback;
};

const guessMediaKeyFromMime = (mimetype = "", fallbackType = "") => {
  const mtype = String(fallbackType || "").trim();
  if (
    mtype === "imageMessage" ||
    mtype === "videoMessage" ||
    mtype === "ptvMessage" ||
    mtype === "audioMessage" ||
    mtype === "stickerMessage" ||
    mtype === "documentMessage"
  ) {
    return mtype;
  }
  const lower = String(mimetype).toLowerCase();
  if (lower.startsWith("image/webp")) return "stickerMessage";
  if (lower.startsWith("image/")) return "imageMessage";
  if (lower.startsWith("video/")) return "videoMessage";
  if (lower.startsWith("audio/")) return "audioMessage";
  return "documentMessage";
};

const ZAPO_CONTEXT_INFO_KEYS = new Set([
  "quotedMessageId",
  "quotedParticipant",
  "quotedRemoteJid",
  "quotedMessage",
  "isForwarded",
  "forwardingScore",
  "mentionedJids",
  "isSpoiler",
  "expirationSeconds",
  "ephemeralSettingTimestamp",
  "disappearingModeInitiator",
  "disappearingModeTrigger",
  "groupSubject",
  "parentGroupJid",
  "raw",
]);

const normalizeContextInfoForZapo = (rawCtx) => {
  if (!rawCtx || typeof rawCtx !== "object") return undefined;
  const out = {};
  const extraRaw =
    rawCtx.raw && typeof rawCtx.raw === "object" ? { ...rawCtx.raw } : {};

  for (const [k, v] of Object.entries(rawCtx)) {
    if (v === undefined) continue;
    if (k === "mentionedJid") {
      if (!out.mentionedJids && Array.isArray(v)) out.mentionedJids = v;
    } else if (ZAPO_CONTEXT_INFO_KEYS.has(k)) {
      if (k !== "raw") out[k] = v;
    } else {
      extraRaw[k] = v;
    }
  }

  if (Object.keys(extraRaw).length > 0) {
    out.raw = extraRaw;
  }
  return Object.keys(out).length > 0 ? out : undefined;
};

const normalizeSendOptions = (client, jid, content, options = {}) => {
  const sendOpts = {};
  const quoted = options?.quoted;
  if (quoted && typeof quoted === "object") {
    const qKey = quoted.key || {};
    const qId = quoted.id || qKey.id;
    const qRemote = qKey.remoteJid || quoted.chat;
    const qFromMe =
      typeof quoted.fromMe === "boolean" ? quoted.fromMe : qKey.fromMe;
    const qParticipant =
      qKey.participant ||
      (qRemote && !isGroupJid(qRemote) ? undefined : quoted.participant);
    const qMessage = quoted.message;
    if (qId) {
      sendOpts.quote = {
        key: {
          remoteJid: qRemote || jid,
          id: qId,
          fromMe: Boolean(qFromMe),
          ...(qParticipant ? { participant: qParticipant } : {}),
        },
        ...(qMessage ? { message: qMessage } : {}),
      };
    }
  } else if (options?.quote) {
    sendOpts.quote = options.quote;
  }

  if (options?.forward !== undefined) {
    sendOpts.forward = options.forward;
  }

  const mentions =
    options?.mentions ||
    (content && typeof content === "object" ? content.mentions : undefined);
  if (Array.isArray(mentions) && mentions.length > 0) {
    sendOpts.mentions = mentions;
  }

  const mergedCtx =
    options?.contextInfo ||
    (content && typeof content === "object" && content.contextInfo)
      ? {
          ...(content?.contextInfo || {}),
          ...(options?.contextInfo || {}),
        }
      : null;
  const zapoCtx = normalizeContextInfoForZapo(mergedCtx);
  if (zapoCtx) {
    sendOpts.contextInfo = zapoCtx;
  }

  if (options?.viewOnce !== undefined) sendOpts.viewOnce = Boolean(options.viewOnce);
  return sendOpts;
};

const createCompatConn = (client, sessionStores) => {
  const conn = {
    client,
    store: sessionStores,
    get user() {
      const creds = client.getCredentials();
      return {
        id: creds?.meJid ? safeDecodeJid(creds.meJid) : "",
        lid: creds?.meLid ? safeDecodeJid(creds.meLid) : "",
        name: creds?.meDisplayName || "",
      };
    },
    get authState() {
      const creds = client.getCredentials();
      return {
        creds: {
          me: creds?.meJid
            ? {
                id: creds.meJid,
                lid: creds.meLid,
                name: creds.meDisplayName,
              }
            : null,
          registered: Boolean(creds?.meJid),
        },
      };
    },
    decodeJid(jid) {
      if (!jid) return jid;
      return safeDecodeJid(jid);
    },
    async sendPresenceUpdate(type, jid) {
      if (type === "available" || type === "unavailable") {
        await client.presence.send(type);
        return;
      }
      if (!jid || typeof jid !== "string") return;
      const target = isGroupJid(jid) ? jid : safeDecodeJid(jid);
      if (type === "composing") {
        await client.presence.sendChatstate(target, { state: "composing" });
      } else if (type === "recording") {
        await client.presence.sendChatstate(target, {
          state: "composing",
          media: "audio",
        });
      } else if (type === "paused") {
        await client.presence.sendChatstate(target, { state: "paused" });
      }
    },
    async resolvePnForLid(lidJid) {
      const clean = safeDecodeJid(lidJid);
      if (!clean) return "";
      if (isUserJid(clean)) return clean;
      if (lidToPnMap.has(clean)) return lidToPnMap.get(clean);
      const creds = client.getCredentials();
      if (creds?.meLid && safeDecodeJid(creds.meLid) === clean && creds.meJid) {
        return safeDecodeJid(creds.meJid);
      }
      const contact = await sessionStores?.contacts
        ?.getByJid?.(clean)
        .catch(() => null);
      if (contact?.phoneNumber) {
        const pn = safeDecodeJid(contact.phoneNumber);
        rememberLidPnPair(clean, pn);
        return pn;
      }
      const dl = await sessionStores?.deviceList
        ?.findByAnyUserJid?.(clean)
        .catch(() => null);
      if (dl?.altUserJid && isUserJid(dl.altUserJid)) {
        const pn = safeDecodeJid(dl.altUserJid);
        rememberLidPnPair(clean, pn);
        return pn;
      }
      return "";
    },
    async resolveLidForPn(pnJid) {
      const clean = safeDecodeJid(pnJid);
      if (!clean) return "";
      if (isLidJid(clean)) return clean;
      if (pnToLidMap.has(clean)) return pnToLidMap.get(clean);
      const creds = client.getCredentials();
      if (creds?.meJid && safeDecodeJid(creds.meJid) === clean && creds.meLid) {
        return safeDecodeJid(creds.meLid);
      }
      const contact = await sessionStores?.contacts
        ?.getByJid?.(clean)
        .catch(() => null);
      if (contact?.lid) {
        const lid = safeDecodeJid(contact.lid);
        rememberLidPnPair(clean, lid);
        return lid;
      }
      return "";
    },
    async sendMessage(jid, content, options = {}) {
      const targetJid = jid;
      const sendOpts = normalizeSendOptions(client, targetJid, content, options);
      let zapoContent = content;

      if (typeof content === "string") {
        zapoContent = content;
      } else if (content && typeof content === "object") {
        if (content.delete) {
          zapoContent = {
            type: "revoke",
            target: content.delete,
          };
        } else if (typeof content.type === "string") {
          zapoContent = content;
        } else if (content.text !== undefined) {
          zapoContent = {
            type: "text",
            text: String(content.text),
          };
        } else if (content.image !== undefined) {
          const media = await resolveMediaBuffer(content.image);
          const mimetype =
            content.mimetype ||
            (await detectMimetypeFromBuffer(media, "image/jpeg"));
          zapoContent = {
            type: "image",
            media,
            mimetype,
            ...(content.caption ? { caption: content.caption } : {}),
          };
        } else if (content.video !== undefined) {
          const media = await resolveMediaBuffer(content.video);
          const mimetype =
            content.mimetype ||
            (await detectMimetypeFromBuffer(media, "video/mp4"));
          zapoContent = {
            type: content.ptv ? "ptv" : "video",
            media,
            mimetype,
            ...(content.caption ? { caption: content.caption } : {}),
            ...(content.gifPlayback ? { gifPlayback: true } : {}),
            ...(content.seconds ? { seconds: content.seconds } : {}),
          };
        } else if (content.audio !== undefined) {
          const media = await resolveMediaBuffer(content.audio);
          const isPtt = Boolean(content.ptt);
          const mimetype =
            content.mimetype ||
            (isPtt
              ? "audio/ogg; codecs=opus"
              : await detectMimetypeFromBuffer(media, "audio/mpeg"));
          zapoContent = {
            type: "audio",
            media,
            ptt: isPtt,
            mimetype,
            ...(content.seconds ? { seconds: content.seconds } : {}),
          };
        } else if (content.sticker !== undefined) {
          const media = await resolveMediaBuffer(content.sticker);
          zapoContent = {
            type: "sticker",
            media,
            mimetype: "image/webp",
            ...(content.isAnimated !== undefined
              ? { isAnimated: Boolean(content.isAnimated) }
              : {}),
          };
        } else if (content.document !== undefined) {
          const media = await resolveMediaBuffer(content.document);
          const mimetype =
            content.mimetype ||
            (await detectMimetypeFromBuffer(media, "application/octet-stream"));
          zapoContent = {
            type: "document",
            media,
            mimetype,
            fileName: content.fileName || "file",
            ...(content.caption ? { caption: content.caption } : {}),
          };
        }
      }

      const res = await client.message.send(targetJid, zapoContent, sendOpts);
      if (res?.id) {
        rememberSentId(res.id);
      }
      const sentProto = res?.id ? outboundProtoById.get(res.id) : undefined;
      const wrapped = {
        ...res,
        key: {
          remoteJid: targetJid,
          fromMe: true,
          id: res?.id,
        },
        ...(sentProto ? { message: sentProto } : {}),
      };
      if (sentProto) {
        cacheMessage(wrapped);
      }
      return wrapped;
    },
    async linkUp(
      jid,
      text,
      sourceUrl,
      thumbnail,
      title,
      body,
      mentions = [],
      quoted = ""
    ) {
      const bannerMeta = await getBannerMetadata(thumbnail);
      const cleanText = String(text || "").replace(/\n{3,}/g, "\n\n").trim();
      const footerText = [title, body].filter(Boolean).join("\n");

      let payload;
      if (bannerMeta?.buffer) {
        if (!bannerMeta.uploaded) {
          bannerMeta.uploaded = await client.message.upload(bannerMeta.buffer, {
            type: "image",
            mimetype: "image/jpeg",
          });
        }
        const up = bannerMeta.uploaded;
        const buttons = sourceUrl
          ? [
              {
                name: "cta_url",
                buttonParamsJson: JSON.stringify({
                  display_text: "Kunjungi Instagram",
                  url: sourceUrl,
                  merchant_url: sourceUrl,
                }),
              },
            ]
          : [];
        payload = {
          interactiveMessage: {
            header: {
              title: title || "",
              subtitle: body || "",
              hasMediaAttachment: true,
              imageMessage: {
                url: up.url,
                directPath: up.directPath,
                mediaKey: up.mediaKey,
                fileSha256: up.fileSha256,
                fileEncSha256: up.fileEncSha256,
                fileLength: up.fileLength,
                mediaKeyTimestamp: up.mediaKeyTimestamp,
                mimetype: "image/jpeg",
                width: bannerMeta.width,
                height: bannerMeta.height,
              },
            },
            body: { text: cleanText },
            ...(footerText ? { footer: { text: footerText } } : {}),
            nativeFlowMessage: {
              buttons,
              messageVersion: 1,
            },
          },
        };
      } else {
        payload = {
          text: footerText ? `${cleanText}\n\n${footerText}` : cleanText,
        };
      }

      const sendOpts = {
        ...(mentions?.length ? { mentions } : {}),
        ...(quoted ? { quoted } : {}),
      };
      return conn.sendMessage(jid, payload, sendOpts);
    },
    async sendImageAsSticker(jid, mediaPath, quoted, options = {}) {
      const buff = await resolveMediaBuffer(mediaPath);
      let result;
      if (options && (options.packname || options.author)) {
        result = await writeExifImg(buff, options);
        await conn.sendMessage(
          jid,
          { sticker: fs.readFileSync(result), ...options },
          { quoted }
        );
      } else {
        result = await imageToWebp(buff);
        await conn.sendMessage(jid, { sticker: result, ...options }, { quoted });
      }
      return result;
    },
    async sendVideoAsSticker(jid, mediaPath, quoted, options = {}) {
      const buff = await resolveMediaBuffer(mediaPath);
      let result;
      if (options && (options.packname || options.author)) {
        result = await writeExifVid(buff, options);
        await conn.sendMessage(
          jid,
          { sticker: fs.readFileSync(result), ...options },
          { quoted }
        );
      } else {
        result = await videoToWebp(buff);
        await conn.sendMessage(jid, { sticker: result, ...options }, { quoted });
      }
      return result;
    },
    async downloadMediaMessage(message) {
      if (!message || typeof message !== "object") {
        throw new Error("Pesan media tidak valid");
      }
      let protoInput = null;
      if (message.message) {
        protoInput = message.message;
      } else if (message.fakeObj?.message) {
        protoInput = message.fakeObj.message;
      } else if (
        message.imageMessage ||
        message.videoMessage ||
        message.ptvMessage ||
        message.audioMessage ||
        message.stickerMessage ||
        message.documentMessage ||
        message.ephemeralMessage
      ) {
        protoInput = message;
      } else {
        const target =
          message.msg && typeof message.msg === "object" ? message.msg : message;
        const mkey = guessMediaKeyFromMime(target.mimetype, message.mtype);
        protoInput = { [mkey]: target };
      }
      const bytes = await client.message.downloadBytes(protoInput);
      return Buffer.from(bytes);
    },
    async downloadAndSaveMediaMessage(
      message,
      filename,
      attachExtension = true
    ) {
      const buffer = await conn.downloadMediaMessage(message);
      const type = await fileTypeFromBuffer(buffer);
      const trueFileName = attachExtension
        ? `${filename}.${type?.ext || "bin"}`
        : filename;
      fs.writeFileSync(trueFileName, buffer);
      return trueFileName;
    },
    async copyNForward(jid, message, forceForward = false, options = {}) {
      const rawMsg = cloneMessagePreserveBytes(message?.message || {});
      const normalized = normalizeMessageContent(rawMsg) || rawMsg;
      const vtype = getContentType(normalized) || Object.keys(normalized)[0];
      let targetPayload = normalized;
      if (vtype && normalized[vtype] && typeof normalized[vtype] === "object") {
        targetPayload = { [vtype]: normalized[vtype] };
      }
      const sendOpts = {
        ...(forceForward ? { forward: { score: 5 } } : {}),
        ...(options?.quoted ? { quoted: options.quoted } : {}),
        ...(options?.mentions ? { mentions: options.mentions } : {}),
        ...(options?.contextInfo ? { contextInfo: options.contextInfo } : {}),
      };
      return conn.sendMessage(jid, targetPayload, sendOpts);
    },
    sendText(jid, text, quoted = "", options = {}) {
      return conn.sendMessage(jid, { text, ...options }, { quoted });
    },
    async readMessages(eventsOrKeys = []) {
      const items = Array.isArray(eventsOrKeys) ? eventsOrKeys : [eventsOrKeys];
      for (const item of items) {
        if (!item) continue;
        if (item.rawEvent?.rawNode && item.rawEvent?.key) {
          await client.message
            .sendReceipt(item.rawEvent, { type: "read" })
            .catch(() => {});
        } else if (item.rawNode && item.key) {
          await client.message
            .sendReceipt(item, { type: "read" })
            .catch(() => {});
        } else {
          const key = item.key || item;
          if (key?.remoteJid && key?.id) {
            await client.message
              .sendReceipt(key.remoteJid, key.id, {
                type: "read",
                ...(key.participant ? { participant: key.participant } : {}),
              })
              .catch(() => {});
          }
        }
      }
    },
    async groupMetadata(groupJid) {
      const meta = await client.group.queryGroupMetadata(groupJid);
      for (const p of meta.participants || []) {
        if (p.lid && p.phoneNumber) rememberLidPnPair(p.lid, p.phoneNumber);
        if (p.jid && p.phoneNumber) rememberLidPnPair(p.jid, p.phoneNumber);
      }
      return {
        id: meta.jid,
        subject: meta.subject,
        owner: meta.owner,
        ownerPn: meta.ownerPhoneNumber,
        desc: meta.desc,
        size: meta.size,
        announce: meta.announce,
        restrict: meta.restrict,
        participants: (meta.participants || []).map((p) => ({
          id: p.jid,
          jid: p.jid,
          lid: p.lid,
          phoneNumber: p.phoneNumber,
          admin: p.isSuperAdmin ? "superadmin" : p.isAdmin ? "admin" : null,
          isAdmin: p.isAdmin,
          isSuperAdmin: p.isSuperAdmin,
        })),
      };
    },
    async groupFetchAllParticipating() {
      const list = await client.group.queryAllGroups();
      const map = {};
      for (const g of list) {
        map[g.jid] = {
          id: g.jid,
          subject: g.subject,
          owner: g.owner,
          ownerPn: g.ownerPhoneNumber,
          participants: g.participants || [],
        };
      }
      return map;
    },
    async query(node, timeoutMs) {
      return client.lowlevel.query(node, timeoutMs);
    },
  };
  return conn;
};

const startBot = async () => {
  try {
    fs.mkdirSync("./utils/zapo", { recursive: true });

    const initialSettings = loadSettings();
    global.pub = initialSettings.public;

    const sqliteBackend = createSqliteStore({ path: SESSIONS_DB_PATH });
    const store = createStore({
      backends: { sqlite: sqliteBackend },
      providers: {
        auth: "sqlite",
        signal: "sqlite",
        preKey: "sqlite",
        session: "sqlite",
        identity: "sqlite",
        senderKey: "sqlite",
        appState: "sqlite",
        privacyToken: "sqlite",
        messages: "sqlite",
        threads: "sqlite",
        contacts: "sqlite",
      },
    });

    const sessionStores = store.session(SESSION_ID);
    sessionStoresRef = sessionStores;
    const existingCreds = await sessionStores.auth.load().catch(() => null);
    const isPaired = Boolean(existingCreds?.meJid);

    if (usePairingCode && !isPaired && !pairingPhoneNumber) {
      let phoneNumber = defaultPairingNumber;
      if (!phoneNumber) {
        console.log(
          "Silakan masukkan nomor WhatsApp Anda untuk mendapatkan Pairing Code."
        );
        phoneNumber = await question("Masukan Nomer Whatsapp (contoh: 6281234567890): ");
      }
      phoneNumber = phoneNumber.replace(/[^0-9]/g, "");
      if (phoneNumber.startsWith("0")) {
        phoneNumber = "62" + phoneNumber.slice(1);
      }
      pairingPhoneNumber = phoneNumber;
    }

    let webVersion;
    try {
      const fetched = await fetchLatestWaWebVersion({});
      if (fetched?.version) {
        webVersion = fetched.version;
      }
    } catch {
      console.log("Gagal fetch version WA Web, memakai default zapo-js...");
    }

    const client = new WaClient(
      {
        store,
        sessionId: SESSION_ID,
        ...(webVersion ? { version: webVersion } : {}),
        ...(process.env.WA_DEVICE_BROWSER
          ? { deviceBrowser: process.env.WA_DEVICE_BROWSER }
          : {}),
        ...(process.env.WA_DEVICE_PLATFORM
          ? { devicePlatform: process.env.WA_DEVICE_PLATFORM }
          : {}),
        ...(process.env.WA_DEVICE_OS
          ? { deviceOsDisplayName: process.env.WA_DEVICE_OS }
          : {}),
        ...(process.env.WA_DEVICE_OS_VERSION
          ? { deviceOsVersion: process.env.WA_DEVICE_OS_VERSION }
          : {}),
        recoverFromClientTooOld: true,
        markOnlineOnConnect: true,
        addons: {
          autoDecrypt: true,
          persistAllSecrets: true,
        },
        linkPreview: {
          enabled: true,
        },
      },
      isPaired ? createNoopLogger() : new ConsoleLogger("info")
    );

    const conn = createCompatConn(client, sessionStores);
    global.client = client;

    client.on("error", (err) => {
      console.error("[ Client Error ]", err?.message || err);
    });

    client.on("message_send", ({ id, message }) => {
      if (id) {
        rememberSentId(id);
        if (message) rememberOutboundProto(id, message);
      }
    });

    client.on("auth_paired", ({ credentials }) => {
      if (credentials?.meJid && credentials?.meLid) {
        rememberLidPnPair(credentials.meJid, credentials.meLid);
      }
      console.log("[ Auth ] Pairing selesai! Menunggu restart koneksi...");
    });

    const triggerPairingCode = async (forceManual = false) => {
      if (forceManual) {
        pairingRequested = false;
      }
      if (
        !usePairingCode ||
        client.getCredentials()?.meJid ||
        !pairingPhoneNumber ||
        pairingRequested
      ) {
        return;
      }
      pairingRequested = true;
      try {
        console.log(`Sedang meminta code untuk ${pairingPhoneNumber}...`);
        let code = await client.auth.requestPairingCode(pairingPhoneNumber);
        code = code?.match(/.{1,4}/g)?.join("-") || code;
        console.log(
          `\n============================\nKODE PAIRING ANDA : ${code}\n============================\n`
        );
      } catch (err) {
        pairingRequested = false;
        console.log("Gagal request code.");
        console.error(err);
      }
    };

    client.on("auth_qr", ({ qr }) => {
      if (usePairingCode) {
        void triggerPairingCode(false);
      } else {
        qrcode.generate(qr, { small: true });
      }
    });

    client.on("auth_pairing_required", ({ forceManual }) => {
      void triggerPairingCode(Boolean(forceManual));
    });

    client.on("message", async (event) => {
      try {
        if (!event?.message) return;

        if (event.key?.remoteJid && event.key?.remoteJidAlt) {
          rememberLidPnPair(event.key.remoteJid, event.key.remoteJidAlt);
        }
        if (event.key?.participant && event.key?.participantAlt) {
          rememberLidPnPair(event.key.participant, event.key.participantAlt);
        }

        const creds = client.getCredentials();
        if (creds?.meJid && creds?.meLid) {
          rememberLidPnPair(creds.meJid, creds.meLid);
        }

        if (event.key?.remoteJid === "status@broadcast") {
          return;
        }

        const workingMsg = event.message.ephemeralMessage?.message
          ? { ...event, message: event.message.ephemeralMessage.message }
          : event;

        cacheMessage({
          key: workingMsg.key,
          message: workingMsg.message,
          pushName: workingMsg.pushName,
          rawNode: workingMsg.rawNode,
        });

        if (
          sentMessageIds.has(workingMsg.key?.id) ||
          (workingMsg.key?.id?.startsWith("BAE5") &&
            workingMsg.key.id.length === 16) ||
          (workingMsg.key?.id?.startsWith("3EB0") &&
            workingMsg.key.id.length === 40)
        ) {
          return;
        }

        const m = myfuncSmsg(conn, workingMsg, sentMessageIds);
        await zeldrisHandler(conn, m, event, global.store, client);
      } catch (err) {
        console.log(err);
      }
    });

    let reconnectTimer = null;
    const connectWithRetry = async () => {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      try {
        console.log("[ Start ] Connecting to the WhatsApp Bot...");
        await client.connect();
      } catch (err) {
        console.log("Gagal terhubung, mencoba ulang...", err?.message || err);
        reconnectTimer = setTimeout(connectWithRetry, 2000);
      }
    };

    client.on("connection", (event) => {
      if (event.status === "open") {
        pairingRequested = false;
        const creds = client.getCredentials();
        if (creds?.meJid && creds?.meLid) {
          rememberLidPnPair(creds.meJid, creds.meLid);
        }
        client.presence.send("available").catch(() => {});
        console.log("[ Start ] Successfully connected to zeldris-bot406");
        return;
      }
      if (event.status === "close") {
        pairingRequested = false;
        if (event.reason === WA_DISCONNECT_REASONS.CLIENT_DISCONNECTED) {
          return;
        }
        if (
          event.isLogout ||
          event.reason === WA_DISCONNECT_REASONS.STREAM_ERROR_DEVICE_REMOVED
        ) {
          console.log(
            `Device Logged Out (${event.reason}), Delete ${SESSIONS_DB_PATH} and Pair Again.`
          );
          return;
        }
        if (event.reason === WA_DISCONNECT_REASONS.STREAM_ERROR_REPLACED) {
          console.log(
            "Connection Replaced, Another New Session Opened, Please Close Current Session First"
          );
          return;
        }
        console.log(
          `Connection closed (${event.reason || event.code || "unknown"}), reconnecting...`
        );
        reconnectTimer = setTimeout(connectWithRetry, 2000);
      }
    });

    const shutdown = async () => {
      if (reconnectTimer) clearTimeout(reconnectTimer);
      await client.disconnect?.().catch(() => {});
      await store.destroy?.().catch(() => {});
      process.exit(0);
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);

    await connectWithRetry();
  } catch (e) {
    console.log(e);
  }
};

startBot().catch((err) => {
  console.log(err);
});
