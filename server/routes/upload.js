import multer from "multer";
import { Router } from "express";
import { config, isSupabaseConfigured } from "../config.js";
import { createAuthenticate } from "../middleware/auth.js";

// This endpoint publishes files at a public address, so it only accepts images (logos, photos).
// Identity and credential documents go through the private verification upload instead.
const EXTENSIONS = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif" };

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter(_req, file, cb) { cb(["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.mimetype) ? null : Object.assign(new Error("Only JPG, PNG, WebP or GIF images can be uploaded here."), { status: 400 }), ["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.mimetype)); },
});

export function createUploadRouter(store) {
  const router = Router();
  const authenticate = createAuthenticate(store);

  router.post("/", authenticate, upload.single("file"), async (req, res, next) => {
    try {
      if (!req.file) return res.status(400).json({ message: "No file uploaded." });

      if (!isSupabaseConfigured) {
        return res.status(503).json({ message: "File uploads are not available — storage is not configured on this server." });
      }

      const ext = EXTENSIONS[req.file.mimetype];
      const filename = `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`;
      const { createClient } = await import("@supabase/supabase-js");
      const supabase = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      // A new Supabase project has no bucket yet, so the first upload would fail.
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

  return router;
}
