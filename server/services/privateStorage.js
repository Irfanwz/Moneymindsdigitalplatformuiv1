import { createHmac, timingSafeEqual } from "node:crypto";
import { config, isMongoConfigured, isSupabaseConfigured } from "../config.js";

// Identity and credential documents live in a PRIVATE bucket (MongoDB GridFS or Supabase Storage).
// The database stores only a reference ("private:<bucket>/<key>"); a short-lived signed URL is created
// whenever an authorised person asks to view the file, so a leaked link stops working after minutes.
export const SIGNED_URL_TTL_SECONDS = 300;
const REF = /^private:([^/]+)\/(.+)$/;

let customFactorySet = false;
let clientFactory = async () => {
  const { createClient } = await import("@supabase/supabase-js");
  return createClient(config.supabaseUrl, config.supabaseServiceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
};
export function setStorageClientFactory(factory) {
  customFactorySet = true;
  clientFactory = factory;
  ensured.clear();
}
const ensured = new Set();

export const isPrivateRef = (value) => typeof value === "string" && REF.test(value);

function signMongoRefToken(key, ttlSeconds) {
  const exp = Date.now() + ttlSeconds * 1000;
  const payload = Buffer.from(JSON.stringify({ key, exp })).toString("base64url");
  const sig = createHmac("sha256", config.jwtSecret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyMongoRefToken(token) {
  if (typeof token !== "string" || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  const expected = createHmac("sha256", config.jwtSecret).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!parsed?.key || typeof parsed.exp !== "number" || Date.now() > parsed.exp) return null;
    return parsed.key;
  } catch {
    return null;
  }
}

async function ensurePrivateBucket(client, bucket) {
  if (ensured.has(bucket)) return;
  const { data: existing } = await client.storage.getBucket(bucket);
  if (!existing) {
    const { error } = await client.storage.createBucket(bucket, { public: false, fileSizeLimit: 10 * 1024 * 1024 });
    if (error && !/already exists/i.test(error.message || "")) throw error;
  } else if (existing.public) {
    const { error } = await client.storage.updateBucket(bucket, { public: false });
    if (error) throw error;
  }
  ensured.add(bucket);
}

export async function uploadPrivate({ buffer, contentType, key, bucket = config.verificationBucket }) {
  if (isMongoConfigured && !customFactorySet) {
    const { store } = await import("../store/index.js");
    if (typeof store.getGridFSBucket === "function") {
      const gridfs = await store.getGridFSBucket("private_docs");
      await new Promise((resolve, reject) => {
        const stream = gridfs.openUploadStream(key, { metadata: { contentType, bucket } });
        stream.on("finish", resolve);
        stream.on("error", reject);
        stream.end(buffer);
      });
      return `private:mongo/${key}`;
    }
  }
  const client = await clientFactory();
  await ensurePrivateBucket(client, bucket);
  const { error } = await client.storage.from(bucket).upload(key, buffer, { contentType, upsert: false });
  if (error) throw Object.assign(new Error("Document upload failed."), { status: 500 });
  return `private:${bucket}/${key}`;
}

export async function signedUrlFor(ref, ttl = SIGNED_URL_TTL_SECONDS) {
  const match = REF.exec(ref || "");
  if (!match) return null;
  if (match[1] === "mongo") {
    const token = signMongoRefToken(match[2], ttl);
    return `/api/upload/private/${token}`;
  }
  const client = await clientFactory();
  const { data, error } = await client.storage.from(match[1]).createSignedUrl(match[2], ttl);
  return error ? null : data?.signedUrl || null;
}

// Replaces stored private references with expiring links before a record leaves the server.
export async function withSignedDocUrls(records) {
  const list = Array.isArray(records) ? records : [records];
  const signed = await Promise.all(list.map(async (record) => {
    if (!record || !isPrivateRef(record.docUrl)) return record;
    return { ...record, docUrl: (await signedUrlFor(record.docUrl)) || "", docUrlExpiresInSeconds: SIGNED_URL_TTL_SECONDS };
  }));
  return Array.isArray(records) ? signed : signed[0];
}

export const privateStorageAvailable = () => isMongoConfigured || isSupabaseConfigured;
