import multer from "multer";
import { Router } from "express";
import { config, isMongoConfigured, isSupabaseConfigured } from "../config.js";
import { createAuthenticate } from "../middleware/auth.js";
import { verifyMongoRefToken } from "../services/privateStorage.js";

// This endpoint publishes files at a public address, so it only accepts images (logos, photos).
// Identity and credential documents go through the private verification upload instead.
const EXTENSIONS = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif" };

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter(_req, file, cb) {
    const ok = ["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.mimetype);
    cb(ok ? null : Object.assign(new Error("Only JPG, PNG, WebP or GIF images can be uploaded here."), { status: 400 }), ok);
  },
});

export function createUploadRouter(store) {
  const router = Router();
  const authenticate = createAuthenticate(store);

  router.post("/", authenticate, upload.single("file"), async (req, res, next) => {
    try {
      if (!req.file) return res.status(400).json({ message: "No file uploaded." });

      const ext = EXTENSIONS[req.file.mimetype];
      const filename = `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`;

      if (isMongoConfigured && typeof store.getGridFSBucket === "function") {
        const gridfs = await store.getGridFSBucket("uploads");
        await new Promise((resolve, reject) => {
          const stream = gridfs.openUploadStream(filename, {
            metadata: { contentType: req.file.mimetype },
          });
          stream.on("finish", resolve);
          stream.on("error", reject);
          stream.end(req.file.buffer);
        });
        return res.json({
          message: "File uploaded successfully.",
          url: `/api/upload/file/${filename}`,
          filename,
        });
      }

      if (!isSupabaseConfigured) {
        return res.status(503).json({ message: "File uploads are not available — storage is not configured on this server." });
      }

      const { createClient } = await import("@supabase/supabase-js");
      const supabase = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      const { data: bucket } = await supabase.storage.getBucket("uploads");
      if (!bucket) {
        const created = await supabase.storage.createBucket("uploads", { public: true, fileSizeLimit: 5 * 1024 * 1024 });
        if (created.error && !/already exists/i.test(created.error.message || "")) throw created.error;
      }

      const { error } = await supabase.storage.from("uploads").upload(filename, req.file.buffer, { contentType: req.file.mimetype });
      if (error) return res.status(500).json({ message: "Upload failed." });

      const { data: { publicUrl } } = supabase.storage.from("uploads").getPublicUrl(filename);
      res.json({ message: "File uploaded successfully.", url: publicUrl, filename });
    } catch (err) { next(err); }
  });

  // Public image serving from MongoDB GridFS
  router.get("/file/:filename", async (req, res, next) => {
    try {
      if (typeof store.getGridFSBucket !== "function") {
        return res.status(404).json({ message: "File not found." });
      }
      const gridfs = await store.getGridFSBucket("uploads");
      const files = await gridfs.find({ filename: req.params.filename }).limit(1).toArray();
      if (!files.length) return res.status(404).json({ message: "File not found." });
      res.setHeader("Content-Type", files[0].metadata?.contentType || "application/octet-stream");
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      const stream = gridfs.openDownloadStream(files[0]._id);
      stream.on("error", next);
      stream.pipe(res);
    } catch (err) { next(err); }
  });

  // Expiring private verification document download from MongoDB GridFS
  router.get("/private/:token", async (req, res, next) => {
    try {
      const key = verifyMongoRefToken(req.params.token);
      if (!key || typeof store.getGridFSBucket !== "function") {
        return res.status(403).json({ message: "Document link is invalid or expired." });
      }
      const gridfs = await store.getGridFSBucket("private_docs");
      const files = await gridfs.find({ filename: key }).limit(1).toArray();
      if (!files.length) return res.status(404).json({ message: "Document not found." });
      res.setHeader("Content-Type", files[0].metadata?.contentType || "application/octet-stream");
      res.setHeader("Cache-Control", "private, no-store");
      const stream = gridfs.openDownloadStream(files[0]._id);
      stream.on("error", next);
      stream.pipe(res);
    } catch (err) { next(err); }
  });

  return router;
}
