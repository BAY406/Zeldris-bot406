import fs from "fs";
import { tmpdir } from "os";
import Crypto from "crypto";
import ff from "fluent-ffmpeg";
import webp from "node-webpmux";
import path from "path";

const tempPath = (ext) =>
  path.join(tmpdir(), `${Crypto.randomBytes(6).toString("hex")}.${ext}`);

const buildExifBuffer = (metadata) => {
  const json = {
    "sticker-pack-id": "https://www.instagram.com/bayulucent_",
    "sticker-pack-name": metadata.packname,
    "sticker-pack-publisher": metadata.author,
    emojis: metadata.categories ? metadata.categories : [""],
  };
  const exifAttr = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57,
    0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
  ]);
  const jsonBuff = Buffer.from(JSON.stringify(json), "utf-8");
  const exif = Buffer.concat([exifAttr, jsonBuff]);
  exif.writeUIntLE(jsonBuff.length, 14, 4);
  return exif;
};

const addExifToWebp = async (wMedia, metadata) => {
  const tmpFileIn = tempPath("webp");
  const tmpFileOut = tempPath("webp");
  fs.writeFileSync(tmpFileIn, wMedia);
  try {
    const img = new webp.Image();
    await img.load(tmpFileIn);
    img.exif = buildExifBuffer(metadata);
    await img.save(tmpFileOut);
    return tmpFileOut;
  } finally {
    if (fs.existsSync(tmpFileIn)) fs.unlinkSync(tmpFileIn);
  }
};

export async function imageToWebp(media) {
  const tmpFileOut = tempPath("webp");
  const tmpFileIn = tempPath("jpg");
  fs.writeFileSync(tmpFileIn, media);

  try {
    await new Promise((resolve, reject) => {
      ff(tmpFileIn)
        .on("error", reject)
        .on("end", () => resolve(true))
        .addOutputOptions([
          "-vcodec",
          "libwebp",
          "-vf",
          "scale=512:512:flags=lanczos:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000,setsar=1",
        ])
        .toFormat("webp")
        .save(tmpFileOut);
    });
    return fs.readFileSync(tmpFileOut);
  } finally {
    if (fs.existsSync(tmpFileOut)) fs.unlinkSync(tmpFileOut);
    if (fs.existsSync(tmpFileIn)) fs.unlinkSync(tmpFileIn);
  }
}

export async function videoToWebp(media) {
  const tmpFileOut = tempPath("webp");
  const tmpFileIn = tempPath("mp4");
  fs.writeFileSync(tmpFileIn, media);

  try {
    await new Promise((resolve, reject) => {
      ff(tmpFileIn)
        .on("error", reject)
        .on("end", () => resolve(true))
        .addOutputOptions([
          "-vcodec",
          "libwebp",
          "-vf",
          "scale='min(320,iw)':min'(320,ih)':force_original_aspect_ratio=decrease,fps=15, pad=320:320:-1:-1:color=white@0.0, split [a][b]; [a] palettegen=reserve_transparent=on:transparency_color=ffffff [p]; [b][p] paletteuse",
          "-loop",
          "0",
          "-ss",
          "00:00:00",
          "-t",
          "00:00:05",
          "-preset",
          "default",
          "-an",
          "-vsync",
          "0",
        ])
        .toFormat("webp")
        .save(tmpFileOut);
    });
    return fs.readFileSync(tmpFileOut);
  } finally {
    if (fs.existsSync(tmpFileOut)) fs.unlinkSync(tmpFileOut);
    if (fs.existsSync(tmpFileIn)) fs.unlinkSync(tmpFileIn);
  }
}

export async function writeExifImg(media, metadata = {}) {
  const wMedia = await imageToWebp(media);
  if (metadata.packname || metadata.author) {
    return addExifToWebp(wMedia, metadata);
  }
  const tmpFileOut = tempPath("webp");
  fs.writeFileSync(tmpFileOut, wMedia);
  return tmpFileOut;
}

export async function writeExifVid(media, metadata = {}) {
  const wMedia = await videoToWebp(media);
  if (metadata.packname || metadata.author) {
    return addExifToWebp(wMedia, metadata);
  }
  const tmpFileOut = tempPath("webp");
  fs.writeFileSync(tmpFileOut, wMedia);
  return tmpFileOut;
}

export async function writeExif(media, metadata = {}) {
  const wMedia = /webp/.test(media.mimetype)
    ? media.data
    : /image/.test(media.mimetype)
      ? await imageToWebp(media.data)
      : /video/.test(media.mimetype)
        ? await videoToWebp(media.data)
        : Buffer.alloc(0);

  if (metadata.packname || metadata.author) {
    return addExifToWebp(wMedia, metadata);
  }
  const tmpFileOut = tempPath("webp");
  fs.writeFileSync(tmpFileOut, wMedia);
  return tmpFileOut;
}

export default {
  imageToWebp,
  videoToWebp,
  writeExifImg,
  writeExifVid,
  writeExif,
};
