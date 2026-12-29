import multer from "multer";
import path from "path";
import fs from "fs";
import { getReimbursementsDir } from "./reimbursement.files";

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    const uploadRoot = getReimbursementsDir();
    if (!fs.existsSync(uploadRoot)) {
      fs.mkdirSync(uploadRoot, {
        recursive: true,
      });
    }
    cb(null, uploadRoot);
  },

  filename: (_req, file, cb) => {
    const extension = path.extname(file.originalname);

    const baseName = path
      .basename(file.originalname, extension)
      .replace(/[^a-zA-Z0-9-_]/g, "-")
      .slice(0, 80);

    const uniqueSuffix = `${Date.now()}-${Math.round(
      Math.random() * 1_000_000,
    )}`;

    cb(null, `${baseName}-${uniqueSuffix}${extension}`);
  },
});

const allowedMimeTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

export const reimbursementUpload = multer({
  storage,

  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 6,
  },

  fileFilter: (_req, file, cb) => {
    if (!allowedMimeTypes.has(file.mimetype)) {
      return cb(new Error("Only JPG, PNG, WEBP and PDF files are allowed."));
    }

    cb(null, true);
  },
});
