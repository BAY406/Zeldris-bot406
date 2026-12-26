import {
  getContentType,
  getContextInfo,
  parseSignalAddressFromJid,
  toUserJid,
  unwrapMessage,
} from "zapo-js";
import chalk from "chalk";
import axios from "axios";
import moment from "moment-timezone";
import { sizeFormatter } from "human-readable";
import util from "util";

export const unixTimestampSeconds = (date = new Date()) =>
  Math.floor(date.getTime() / 1000);

export const generateMessageTag = (epoch) => {
  let tag = unixTimestampSeconds().toString();
  if (epoch) tag += ".--" + epoch;
  return tag;
};

export const processTime = (timestamp, now) => {
  return moment.duration(now - moment(timestamp * 1000)).asSeconds();
};

export const getRandom = (ext) => {
  return `${Math.floor(Math.random() * 10000)}${ext}`;
};

export const getBuffer = async (url, options = {}) => {
  try {
    const res = await axios({
      method: "get",
      url,
      headers: {
        DNT: 1,
        "Upgrade-Insecure-Request": 1,
      },
      ...options,
      responseType: "arraybuffer",
    });
    return res.data;
  } catch (err) {
    return err;
  }
};

export const fetchJson = async (url, options = {}) => {
  try {
    const res = await axios({
      method: "GET",
      url,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
      ...options,
    });
    return res.data;
  } catch (err) {
    return err;
  }
};

export const runtime = function (seconds) {
  seconds = Number(seconds);
  const d = Math.floor(seconds / (3600 * 24));
  const h = Math.floor((seconds % (3600 * 24)) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const dDisplay = d > 0 ? d + (d == 1 ? " day, " : " days, ") : "";
  const hDisplay = h > 0 ? h + (h == 1 ? " hour, " : " hours, ") : "";
  const mDisplay = m > 0 ? m + (m == 1 ? " minute, " : " minutes, ") : "";
  const sDisplay = s > 0 ? s + (s == 1 ? " second" : " seconds") : "";
  return dDisplay + hDisplay + mDisplay + sDisplay;
};

export const clockString = (ms) => {
  const h = isNaN(ms) ? "--" : Math.floor(ms / 3600000);
  const m = isNaN(ms) ? "--" : Math.floor(ms / 60000) % 60;
  const s = isNaN(ms) ? "--" : Math.floor(ms / 1000) % 60;
  return [h, m, s].map((v) => v.toString().padStart(2, "0")).join(":");
};

export const sleep = async (ms) => {
  return new Promise((resolve) => setTimeout(resolve, ms));
};

export const delay = sleep;

export const isUrl = (url) => {
  return url.match(
    new RegExp(
      /https?:\/\/(www\.)?[-a-zA-Z0-9@:%._+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_+.~#?&/=]*)/,
      "gi"
    )
  );
};

export const getTime = (formatStr, date) => {
  if (date) {
    return moment(date).locale("id").format(formatStr);
  }
  return moment.tz("Asia/Jakarta").locale("id").format(formatStr);
};

export const formatDate = (n, locale = "id") => {
  const d = new Date(n);
  return d.toLocaleDateString(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
};

export const tanggal = (numer) => {
  const myMonths = [
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
  ];
  const myDays = [
    "Minggu",
    "Senin",
    "Selasa",
    "Rabu",
    "Kamis",
    "Jum'at",
    "Sabtu",
  ];
  const tgl = new Date(numer);
  const day = tgl.getDate();
  const bulan = tgl.getMonth();
  const thisDay = myDays[tgl.getDay()];
  const year = tgl.getFullYear();
  const time = moment.tz("Asia/Jakarta").format("DD/MM HH:mm:ss");
  return `${thisDay}, ${day} - ${myMonths[bulan]} - ${year} - ${time}`;
};

export const jsonformat = (string) => {
  return JSON.stringify(string, null, 2);
};

export function format(...args) {
  return util.format(...args);
}

export const logic = (check, inp, out) => {
  if (inp.length !== out.length) {
    throw new Error("Input and Output must have same length");
  }
  for (const i in inp) {
    if (util.isDeepStrictEqual(check, inp[i])) return out[i];
  }
  return null;
};

export const bytesToSize = (bytes, decimals = 2) => {
  if (bytes === 0) return "0 Bytes";
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ["Bytes", "KB", "MB", "GB", "TB", "PB", "EB", "ZB", "YB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + " " + sizes[i];
};

export const getSizeMedia = (targetPath) => {
  return new Promise((resolve, reject) => {
    if (/^https?:\/\//.test(targetPath)) {
      axios
        .get(targetPath)
        .then((res) => {
          const length = parseInt(res.headers["content-length"], 10);
          const size = bytesToSize(length, 3);
          if (!isNaN(length)) resolve(size);
          else reject(new Error("Missing content-length header"));
        })
        .catch(reject);
    } else if (Buffer.isBuffer(targetPath)) {
      const length = Buffer.byteLength(targetPath);
      const size = bytesToSize(length, 3);
      if (!isNaN(length)) resolve(size);
      else reject(new Error("Invalid buffer"));
    } else {
      reject(new Error("Unsupported media path"));
    }
  });
};

export const parseMention = (text = "") => {
  return [...text.matchAll(/@([0-9]{5,16}|0)/g)].map(
    (v) => v[1] + "@s.whatsapp.net"
  );
};

export const getGroupAdmins = (participants = []) => {
  const admins = [];
  for (const i of participants) {
    if (
      i.isSuperAdmin ||
      i.isAdmin ||
      i.admin === "superadmin" ||
      i.admin === "admin"
    ) {
      admins.push(i.jid || i.id);
    }
  }
  return admins;
};

export const formatp = sizeFormatter({
  std: "JEDEC",
  decimalPlaces: 2,
  keepTrailingZeroes: false,
  render: (literal, symbol) => `${literal} ${symbol}B`,
});

export const removeEmojis = (string) => {
  const regex =
    /(?:[\u2700-\u27bf]|(?:\ud83c[\udde6-\uddff]){2}|[\ud800-\udbff][\udc00-\udfff]|[\u0023-\u0039]\ufe0f?\u20e3|\u3299|\u3297|\u303d|\u3030|\u24c2|\ud83c[\udd70-\udd71]|\ud83c[\udd7e-\udd7f]|\ud83c\udd8e|\ud83c[\udd91-\udd9a]|\ud83c[\udde6-\uddff]|\ud83c[\ude01-\ude02]|\ud83c\ude1a|\ud83c\ude2f|\ud83c[\ude32-\ude3a]|\ud83c[\ude50-\ude51]|\u203c|\u2049|[\u25aa-\u25ab]|\u25b6|\u25c0|[\u25fb-\u25fe]|\u00a9|\u00ae|\u2122|\u2139|\ud83c\udc04|[\u2600-\u26FF]|\u2b05|\u2b06|\u2b07|\u2b1b|\u2b1c|\u2b50|\u2b55|\u231a|\u231b|\u2328|\u23cf|[\u23e9-\u23f3]|[\u23f8-\u23fa]|\ud83c\udccf|\u2934|\u2935|[\u2190-\u21ff])/g;
  return string.replace(regex, "");
};

export const safeDecodeJid = (jid) => {
  if (!jid || typeof jid !== "string") return "";
  try {
    return toUserJid(jid);
  } catch {
    return jid;
  }
};

export const areJidsSameUser = (jid1, jid2) => {
  if (!jid1 || !jid2) return false;
  try {
    const a = parseSignalAddressFromJid(String(jid1));
    const b = parseSignalAddressFromJid(String(jid2));
    return a.user === b.user && a.server === b.server;
  } catch {
    return safeDecodeJid(jid1) === safeDecodeJid(jid2);
  }
};

export const matchesAnyJid = (candidates, ...targets) =>
  targets.some(
    (target) =>
      target &&
      candidates.some(
        (candidate) => candidate && areJidsSameUser(candidate, target)
      )
  );

export const normalizeMessageContent = (rawMessage) => {
  if (!rawMessage || typeof rawMessage !== "object") return rawMessage;
  let current = rawMessage;
  for (let i = 0; i < 8 && current && typeof current === "object"; i++) {
    if (current.editedMessage?.message) {
      current = current.editedMessage.message;
      continue;
    }
    const unwrapped = unwrapMessage(current);
    if (unwrapped && unwrapped !== current) {
      current = unwrapped;
      continue;
    }
    break;
  }
  return current;
};

// Salin proto tanpa merusak Buffer/Uint8Array dan Long
export const cloneMessagePreserveBytes = (val) => {
  if (val === null || val === undefined || typeof val !== "object") return val;
  if (val instanceof Uint8Array) return Uint8Array.from(val);
  if (typeof val.toNumber === "function" && "low" in val && "high" in val) {
    return Object.assign(Object.create(Object.getPrototypeOf(val)), val);
  }
  if (Array.isArray(val)) return val.map(cloneMessagePreserveBytes);
  const copy = {};
  for (const [k, v] of Object.entries(val)) {
    if (typeof v === "function") continue;
    copy[k] = cloneMessagePreserveBytes(v);
  }
  return copy;
};

const isBotGeneratedId = (id, sentMessageIds) => {
  if (!id) return false;
  if (sentMessageIds?.has(id)) return true;
  return (
    (id.startsWith("BAE5") && id.length === 16) ||
    (id.startsWith("3EB0") && id.length === 40)
  );
};

const extractTextFromContent = (type, msg, rawMessage) => {
  if (!msg) return rawMessage?.conversation || "";
  if (typeof msg === "string") return msg;
  return (
    msg.text ||
    msg.caption ||
    msg.contentText ||
    msg.selectedDisplayText ||
    msg.title ||
    rawMessage?.conversation ||
    (type === "listResponseMessage" &&
      msg.singleSelectReply?.selectedRowId) ||
    (type === "buttonsResponseMessage" && msg.selectedButtonId) ||
    (type === "templateButtonReplyMessage" && msg.selectedId) ||
    ""
  );
};

function getTypeMessage(message) {
  const type = Object.keys(message);
  const restype =
    (!["senderKeyDistributionMessage", "messageContextInfo"].includes(type[0]) &&
      type[0]) ||
    (type.length >= 3 && type[1] !== "messageContextInfo" && type[1]) ||
    type[type.length - 1] ||
    Object.keys(message)[0];
  return restype;
}

// Bungkus event pesan zapo-js ke objek standar `m`
export const smsg = (conn, rawEvent, sentMessageIds) => {
  if (!rawEvent) return rawEvent;
  if (!rawEvent.message) return rawEvent;

  const key = rawEvent.key ? { ...rawEvent.key } : {};
  const msgObj = cloneMessagePreserveBytes(rawEvent.message);
  const decodeJid =
    typeof conn?.decodeJid === "function" ? conn.decodeJid : safeDecodeJid;

  const m = {
    key,
    rawNode: rawEvent.rawNode,
    rawEvent,
    timestampSeconds: rawEvent.timestampSeconds,
    expirationSeconds: rawEvent.expirationSeconds,
    pushName: rawEvent.pushName || "No Name",
    message: msgObj,
  };

  if (m.key) {
    m.id = m.key.id;
    m.isBaileys = isBotGeneratedId(m.id, sentMessageIds);
    m.chat = m.key.remoteJid;
    m.fromMe = Boolean(m.key.fromMe);
    m.isGroup =
      Boolean(m.key.isGroup) || Boolean(m.chat?.endsWith("@g.us"));
    const mePn = conn?.user?.id || "";
    const meLid = conn?.user?.lid || "";
    m.sender = decodeJid(
      (m.fromMe && (m.chat?.endsWith("@lid") && meLid ? meLid : mePn)) ||
        rawEvent.participant ||
        m.key.participant ||
        m.chat ||
        ""
    );
    m.senderAlt = decodeJid(
      (m.fromMe && (m.sender?.endsWith("@lid") ? mePn : meLid)) ||
        m.key.participantAlt ||
        m.key.remoteJidAlt ||
        ""
    );
    if (m.isGroup) {
      m.participant = decodeJid(
        m.key.participant || rawEvent.participant || ""
      );
    }
  }

  if (m.message) {
    const normalized = normalizeMessageContent(m.message) || m.message;
    m.mtype = getContentType(normalized) || getTypeMessage(normalized);

    if (m.mtype === "productMessage" && normalized[m.mtype]?.message) {
      const innerType = getContentType(normalized[m.mtype].message);
      m.msg = normalized[m.mtype].message[innerType];
    } else {
      m.msg = normalized[m.mtype];
    }

    m.body = extractTextFromContent(m.mtype, m.msg, normalized);
    m.text = extractTextFromContent(m.mtype, m.msg, m.message);

    const ctx =
      (typeof m.msg === "object" && m.msg !== null && m.msg.contextInfo) ||
      getContextInfo(m.message) ||
      null;
    m.mentionedJid = Array.isArray(ctx?.mentionedJid) ? ctx.mentionedJid : [];

    const quotedRaw = ctx?.quotedMessage || null;
    if (quotedRaw) {
      const normalizedQuoted = normalizeMessageContent(quotedRaw) || quotedRaw;
      let qType =
        getContentType(normalizedQuoted) || Object.keys(normalizedQuoted)[0];
      let qContent = normalizedQuoted[qType];

      if (qType === "productMessage" && qContent?.message) {
        qType = getContentType(qContent.message);
        qContent = qContent.message[qType];
      }

      if (typeof qContent === "string") {
        qContent = { text: qContent };
      } else if (!qContent || typeof qContent !== "object") {
        qContent = {};
      } else {
        qContent = { ...qContent };
      }

      m.quoted = qContent;
      m.quoted.mtype = qType;
      m.quoted.id = ctx.stanzaId;
      m.quoted.chat = ctx.remoteJid || m.chat;
      m.quoted.isBaileys = isBotGeneratedId(m.quoted.id, sentMessageIds);
      m.quoted.sender = decodeJid(ctx.participant || "");
      m.quoted.fromMe =
        (!!conn?.user?.id && areJidsSameUser(m.quoted.sender, conn.user.id)) ||
        (!!conn?.user?.lid && areJidsSameUser(m.quoted.sender, conn.user.lid));
      m.quoted.text = extractTextFromContent(
        qType,
        m.quoted,
        normalizedQuoted
      );
      m.quoted.mentionedJid = Array.isArray(m.quoted.contextInfo?.mentionedJid)
        ? m.quoted.contextInfo.mentionedJid
        : [];

      const vM = (m.quoted.fakeObj = {
        key: {
          remoteJid: m.quoted.chat,
          fromMe: m.quoted.fromMe,
          id: m.quoted.id,
          ...(m.isGroup && m.quoted.sender
            ? { participant: m.quoted.sender }
            : {}),
        },
        message: cloneMessagePreserveBytes(quotedRaw),
        ...(m.isGroup ? { participant: m.quoted.sender } : {}),
      });

      m.getQuotedObj = m.getQuotedMessage = async () => {
        if (!m.quoted.id) return false;
        const stored = global.store?.loadMessage
          ? await global.store.loadMessage(m.chat, m.quoted.id)
          : null;
        return stored
          ? smsg(conn, stored, sentMessageIds)
          : smsg(conn, vM, sentMessageIds);
      };

      m.quoted.delete = () =>
        conn.sendMessage(m.quoted.chat, { delete: vM.key });

      m.quoted.copyNForward = (jid, forceForward = false, options = {}) =>
        conn.copyNForward(jid, vM, forceForward, options);

      m.quoted.download = () => conn.downloadMediaMessage(m.quoted);
    } else {
      m.quoted = null;
    }
  }

  if (
    typeof m.msg === "object" &&
    m.msg !== null &&
    (m.msg.url || m.msg.directPath)
  ) {
    m.download = () => conn.downloadMediaMessage(m);
  }

  m.reply = (text, chatId = m.chat, options = {}) =>
    Buffer.isBuffer(text)
      ? conn.sendMessage(
          chatId,
          {
            document: text,
            fileName: "file",
            mimetype: "application/octet-stream",
            ...options,
          },
          { quoted: m }
        )
      : conn.sendText(chatId, text, m, { ...options });

  m.copy = () =>
    smsg(
      conn,
      {
        key: { ...m.key },
        message: cloneMessagePreserveBytes(m.message),
        pushName: m.pushName,
        rawNode: m.rawNode,
        timestampSeconds: m.timestampSeconds,
      },
      sentMessageIds
    );

  m.copyNForward = (jid = m.chat, forceForward = false, options = {}) =>
    conn.copyNForward(jid, m, forceForward, options);

  return m;
};

export { chalk };
