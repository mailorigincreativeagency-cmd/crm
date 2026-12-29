import fs from "fs/promises";
import path from "path";

export interface ValidatedAttachmentType {
  extension: string; // without leading dot, lowercase
  mimeType: string;
  inlineSafe: boolean;
}

const BLOCKED_EXTENSIONS = new Set([
  // Executables & installers
  "exe", "msi", "msp", "dll", "com", "scr", "bat", "cmd", "sh", "bash", "zsh",
  "bin", "elf", "app", "dmg", "pkg", "deb", "rpm", "apk", "ipa", "jar", "war",
  "sys", "drv", "ocx", "cpl", "reg", "lnk", "pif", "hta", "iso",
  // Scripts & server code
  "js", "mjs", "cjs", "jsx", "ts", "tsx", "php", "phtml", "py", "rb", "pl",
  "ps1", "psm1", "vbs", "vbe", "wsf", "wsh", "go", "rs", "java", "c", "cpp",
  "cs", "asp", "aspx", "jsp", "cgi", "lua", "sql",
  // HTML & SVG (XSS risk)
  "html", "htm", "xhtml", "mhtml", "mht", "shtml", "svg", "svgz", "xml", "xsl",
  // Macro-enabled Office formats
  "docm", "dotm", "xlsm", "xltm", "xlam", "pptm", "potm", "ppam", "ppsm",
]);

const ALLOWED_EXTENSIONS = new Set([
  // Images
  "jpg", "jpeg", "png", "webp", "gif",
  // PDF
  "pdf",
  // Office / OpenDocument
  "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp",
  // Plain text / CSV
  "txt", "csv",
  // Archive
  "zip",
  // Audio
  "mp3", "wav", "m4a", "ogg", "aac",
  // Video
  "mp4", "webm", "mov",
]);

export const INLINE_SAFE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "audio/mpeg",
  "audio/wav",
  "audio/mp4",
  "audio/ogg",
  "audio/aac",
  "video/mp4",
  "video/webm",
]);

const EXPECTED_MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation",
  txt: "text/plain",
  csv: "text/csv",
  zip: "application/zip",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  aac: "audio/aac",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};

const DANGEROUS_TEXT_PATTERNS = [
  /^\s*<!doctype\s+html/i,
  /^\s*<html[\s>]/i,
  /^\s*<svg[\s>]/i,
  /^\s*<\?xml[\s\S]{0,300}<svg[\s>]/i,
  /^\s*<\?php/i,
  /^\s*#!\/(bin|usr)\//i,
  /<script[\s>]/i,
  /<iframe[\s>]/i,
  /<object[\s>]/i,
  /<embed[\s>]/i,
  /javascript\s*:/i,
];

function startsWithBytes(buf: Buffer, bytes: number[], offset = 0): boolean {
  if (buf.length < offset + bytes.length) return false;
  for (let i = 0; i < bytes.length; i++) {
    if (buf[offset + i] !== bytes[i]) return false;
  }
  return true;
}

function isExecutableBinaryHeader(head: Buffer): boolean {
  // PE/MZ (Windows EXE/DLL/MSI-like)
  if (startsWithBytes(head, [0x4d, 0x5a])) return true;
  // ELF (Linux binary)
  if (startsWithBytes(head, [0x7f, 0x45, 0x4c, 0x46])) return true;
  // Mach-O (macOS binary)
  if (
    startsWithBytes(head, [0xfe, 0xed, 0xfa, 0xce]) ||
    startsWithBytes(head, [0xfe, 0xed, 0xfa, 0xcf]) ||
    startsWithBytes(head, [0xce, 0xfa, 0xed, 0xfe]) ||
    startsWithBytes(head, [0xcf, 0xfa, 0xed, 0xfe])
  ) {
    return true;
  }
  // Java class / shell shebang
  if (startsWithBytes(head, [0xca, 0xfe, 0xba, 0xbe])) return true;
  if (startsWithBytes(head, [0x23, 0x21])) return true; // #!
  return false;
}

function isOle2Header(head: Buffer): boolean {
  return startsWithBytes(head, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
}

function isZipHeader(head: Buffer): boolean {
  return (
    startsWithBytes(head, [0x50, 0x4b, 0x03, 0x04]) ||
    startsWithBytes(head, [0x50, 0x4b, 0x05, 0x06]) ||
    startsWithBytes(head, [0x50, 0x4b, 0x07, 0x08])
  );
}

/**
 * Reads ZIP central directory entry names using only the trailing <= 65 KB + 22 bytes,
 * so even a 25 MB archive uses almost zero RAM.
 */
async function readZipEntryNames(
  fh: fs.FileHandle,
  fileSize: number,
): Promise<string[] | null> {
  if (fileSize < 22) return null;
  const tailLen = Math.min(fileSize, 65557);
  const tail = Buffer.alloc(tailLen);
  await fh.read(tail, 0, tailLen, fileSize - tailLen);

  // Locate End of Central Directory (EOCD): PK\x05\x06
  let eocdPos = -1;
  for (let i = tailLen - 22; i >= 0; i--) {
    if (
      tail[i] === 0x50 &&
      tail[i + 1] === 0x4b &&
      tail[i + 2] === 0x05 &&
      tail[i + 3] === 0x06
    ) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos === -1) return null;

  const cdSize = tail.readUInt32LE(eocdPos + 12);
  const cdOffset = tail.readUInt32LE(eocdPos + 16);
  if (cdSize === 0) return [];
  // Cap read to 2 MB to guard against malformed central directory bombs
  if (cdSize > 2 * 1024 * 1024 || cdOffset + cdSize > fileSize) return null;

  const cdBuf = Buffer.alloc(cdSize);
  await fh.read(cdBuf, 0, cdSize, cdOffset);

  const names: string[] = [];
  let pos = 0;
  while (pos + 46 <= cdBuf.length) {
    if (
      cdBuf[pos] !== 0x50 ||
      cdBuf[pos + 1] !== 0x4b ||
      cdBuf[pos + 2] !== 0x01 ||
      cdBuf[pos + 3] !== 0x02
    ) {
      break;
    }
    const nameLen = cdBuf.readUInt16LE(pos + 28);
    const extraLen = cdBuf.readUInt16LE(pos + 30);
    const commentLen = cdBuf.readUInt16LE(pos + 32);
    if (pos + 46 + nameLen > cdBuf.length) break;
    names.push(cdBuf.toString("utf8", pos + 46, pos + 46 + nameLen).toLowerCase());
    pos += 46 + nameLen + extraLen + commentLen;
    if (names.length > 5000) break;
  }
  return names;
}

function isValidPlainTextBuffer(buf: Buffer): { valid: boolean; reason?: string } {
  if (buf.length === 0) {
    return { valid: false, reason: "File is empty." };
  }
  // Reject NUL bytes (binary masquerading as .txt/.csv)
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] === 0x00) {
      return { valid: false, reason: "Binary content is not allowed in text or CSV files." };
    }
  }
  let controlCount = 0;
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    // Disallow suspicious ASCII control chars except tab/LF/CR
    if (b < 0x09 || (b > 0x0d && b < 0x20 && b !== 0x1b)) {
      controlCount++;
    }
  }
  if (controlCount / buf.length > 0.02) {
    return { valid: false, reason: "File content does not look like plain text." };
  }
  const text = buf.toString("utf8");
  for (const re of DANGEROUS_TEXT_PATTERNS) {
    if (re.test(text)) {
      return {
        valid: false,
        reason: "HTML, SVG, and script content are not allowed.",
      };
    }
  }
  return { valid: true };
}

function detectImageOrMedia(ext: string, head: Buffer): boolean {
  switch (ext) {
    case "jpg":
    case "jpeg":
      return startsWithBytes(head, [0xff, 0xd8, 0xff]);
    case "png":
      return startsWithBytes(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "webp":
      return (
        head.length >= 12 &&
        head.toString("ascii", 0, 4) === "RIFF" &&
        head.toString("ascii", 8, 12) === "WEBP"
      );
    case "gif": {
      const sig = head.toString("ascii", 0, 6);
      return sig === "GIF87a" || sig === "GIF89a";
    }
    case "pdf": {
      const snippet = head.toString("latin1", 0, Math.min(head.length, 1024));
      if (/<(html|svg|script|!doctype)/i.test(snippet.slice(0, 64))) return false;
      return snippet.includes("%PDF-");
    }
    case "mp3": {
      if (head.toString("ascii", 0, 3) === "ID3") return true;
      // MPEG audio frame sync: 11 set bits (0xFF followed by 0xE0..0xFF)
      return head.length >= 2 && head[0] === 0xff && (head[1] & 0xe0) === 0xe0;
    }
    case "wav":
      return (
        head.length >= 12 &&
        head.toString("ascii", 0, 4) === "RIFF" &&
        head.toString("ascii", 8, 12) === "WAVE"
      );
    case "ogg":
      return head.toString("ascii", 0, 4) === "OggS";
    case "aac":
      if (
        head.length >= 2 &&
        head[0] === 0xff &&
        (head[1] === 0xf1 || head[1] === 0xf9)
      ) {
        return true;
      }
      return head.length >= 12 && head.toString("ascii", 4, 8) === "ftyp";
    case "m4a":
    case "mp4": {
      if (head.length < 12 || head.toString("ascii", 4, 8) !== "ftyp") return false;
      const brand = head.toString("ascii", 8, 12);
      if (ext === "m4a") {
        return /^(M4A |M4B |isom|mp41|mp42)$/i.test(brand);
      }
      return /^(isom|iso2|iso3|iso4|iso5|iso6|mp41|mp42|avc1|dash|M4V |M4VP|MSNV|f4v )/i.test(
        brand,
      );
    }
    case "mov": {
      if (head.length < 12) return false;
      const box = head.toString("ascii", 4, 8);
      if (box === "ftyp") {
        const brand = head.toString("ascii", 8, 12);
        return /^(qt  |moov|isom|mp42)$/i.test(brand);
      }
      return /^(moov|mdat|free|wide|pnot)$/.test(box);
    }
    case "webm": {
      if (!startsWithBytes(head, [0x1a, 0x45, 0xdf, 0xa3])) return false;
      const headerStr = head.toString("latin1", 0, Math.min(head.length, 64)).toLowerCase();
      return headerStr.includes("webm") || headerStr.includes("matroska");
    }
    default:
      return false;
  }
}

export function sanitizeOriginalFilename(rawName: string): string {
  let str = String(rawName || "file");
  // busboy/multer decodes UTF-8 multipart filenames as latin1 by default;
  // recover UTF-8 cleanly (e.g. Hindi/emoji filenames) without mangling real ASCII/UTF-8.
  if (/[^\x00-\x7f]/.test(str) && [...str].every((ch) => ch.charCodeAt(0) <= 0xff)) {
    const decoded = Buffer.from(str, "latin1").toString("utf8");
    if (!decoded.includes("\uFFFD")) {
      str = decoded;
    }
  }
  const base = path.basename(str.replace(/\\/g, "/"));
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 255);
  return cleaned || "file";
}

/**
 * Validates both the declared extension AND the actual file content on disk
 * (reading only small headers/trailers, never loading 25 MB into RAM).
 */
export async function validateUploadedAttachmentFile(
  filePath: string,
  originalName: string,
): Promise<{ ok: true; type: ValidatedAttachmentType } | { ok: false; error: string }> {
  const cleanName = sanitizeOriginalFilename(originalName);
  const rawExt = path.extname(cleanName).replace(/^\./, "").toLowerCase();

  if (!rawExt) {
    return { ok: false, error: "Files without an extension are not allowed." };
  }
  if (BLOCKED_EXTENSIONS.has(rawExt)) {
    return {
      ok: false,
      error: `".${rawExt}" files are blocked for security reasons.`,
    };
  }
  if (!ALLOWED_EXTENSIONS.has(rawExt)) {
    return {
      ok: false,
      error: `".${rawExt}" is not a supported file type.`,
    };
  }

  let fh: fs.FileHandle | null = null;
  try {
    fh = await fs.open(filePath, "r");
    const stat = await fh.stat();
    if (stat.size <= 0) {
      return { ok: false, error: "Empty files cannot be uploaded." };
    }

    const headLen = Math.min(stat.size, 65536);
    const head = Buffer.alloc(headLen);
    await fh.read(head, 0, headLen, 0);

    // Block executable binaries regardless of extension
    if (isExecutableBinaryHeader(head)) {
      return {
        ok: false,
        error: "Executable or script file content is not allowed.",
      };
    }

    // Plain text & CSV
    if (rawExt === "txt" || rawExt === "csv") {
      const check = isValidPlainTextBuffer(head);
      if (!check.valid) {
        return { ok: false, error: check.reason || "Invalid text file." };
      }
      return {
        ok: true,
        type: {
          extension: rawExt,
          mimeType: EXPECTED_MIME_BY_EXT[rawExt],
          inlineSafe: false, // force download to prevent browser script execution
        },
      };
    }

    // Legacy OLE2 Office (.doc, .xls, .ppt)
    if (rawExt === "doc" || rawExt === "xls" || rawExt === "ppt") {
      if (!isOle2Header(head)) {
        return {
          ok: false,
          error: `File content does not match ".${rawExt}" Office format.`,
        };
      }
      return {
        ok: true,
        type: {
          extension: rawExt,
          mimeType: EXPECTED_MIME_BY_EXT[rawExt],
          inlineSafe: false,
        },
      };
    }

    // ZIP / OOXML / OpenDocument
    if (
      rawExt === "zip" ||
      rawExt === "docx" ||
      rawExt === "xlsx" ||
      rawExt === "pptx" ||
      rawExt === "odt" ||
      rawExt === "ods" ||
      rawExt === "odp"
    ) {
      if (!isZipHeader(head)) {
        return {
          ok: false,
          error: `File content does not match ".${rawExt}" format.`,
        };
      }

      if (rawExt !== "zip") {
        const entries = await readZipEntryNames(fh, stat.size);
        if (!entries || entries.length === 0) {
          return {
            ok: false,
            error: `Invalid or corrupted ".${rawExt}" archive.`,
          };
        }
        // Reject macro-enabled Office content even if renamed to .docx/.xlsx/.pptx
        if (entries.some((e) => e.endsWith("vbaproject.bin"))) {
          return {
            ok: false,
            error: "Macro-enabled Office files are not allowed.",
          };
        }
        if (rawExt === "docx") {
          const valid =
            entries.includes("[content_types].xml") &&
            entries.some((e) => e.startsWith("word/"));
          if (!valid) {
            return { ok: false, error: 'File content does not match ".docx" format.' };
          }
        } else if (rawExt === "xlsx") {
          const valid =
            entries.includes("[content_types].xml") &&
            entries.some((e) => e.startsWith("xl/"));
          if (!valid) {
            return { ok: false, error: 'File content does not match ".xlsx" format.' };
          }
        } else if (rawExt === "pptx") {
          const valid =
            entries.includes("[content_types].xml") &&
            entries.some((e) => e.startsWith("ppt/"));
          if (!valid) {
            return { ok: false, error: 'File content does not match ".pptx" format.' };
          }
        } else if (rawExt === "odt" || rawExt === "ods" || rawExt === "odp") {
          const valid = entries.includes("mimetype") && entries.includes("content.xml");
          if (!valid) {
            return {
              ok: false,
              error: `File content does not match ".${rawExt}" format.`,
            };
          }
        }
      }

      return {
        ok: true,
        type: {
          extension: rawExt,
          mimeType: EXPECTED_MIME_BY_EXT[rawExt],
          inlineSafe: false, // always download
        },
      };
    }

    // Images, PDF, audio, video
    if (!detectImageOrMedia(rawExt, head)) {
      return {
        ok: false,
        error: `File content does not match ".${rawExt}". Renamed, HTML, SVG, or script files are rejected.`,
      };
    }

    const mimeType = EXPECTED_MIME_BY_EXT[rawExt];
    return {
      ok: true,
      type: {
        extension: rawExt,
        mimeType,
        inlineSafe: INLINE_SAFE_MIMES.has(mimeType),
      },
    };
  } finally {
    await fh?.close().catch(() => {});
  }
}
