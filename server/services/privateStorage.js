import { config, isSupabaseConfigured } from "../config.js";

// Identity and credential documents live in a PRIVATE bucket. The database stores only a
// reference ("private:<bucket>/<key>"); a short-lived signed URL is created whenever an
// authorised person asks to view the file, so a leaked link stops working after minutes.
export const SIGNED_URL_TTL_SECONDS = 300;
const REF = /^private:([^/]+)\/(.+)$/;

let clientFactory = async () => {
  const { createClient } = await import("@supabase/supabase-js");
  return createClient(config.supabaseUrl, config.supabaseServiceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
};
export function setStorageClientFactory(factory) { clientFactory = factory; ensured.clear(); }
const ensured = new Set();

export const isPrivateRef = (value) => typeof value === "string" && REF.test(value);

async function ensurePrivateBucket(client, bucket) {
  if (ensured.has(bucket)) return;
  const { data: existing } = await client.storage.getBucket(bucket);
  if (!existing) {
    const { error } = await client.storage.createBucket(bucket, { public: false, fileSizeLimit: 10 * 1024 * 1024 });
    if (error && !/already exists/i.test(error.message || "")) throw error;
  } else if (existing.public) {
    // A bucket created as public would expose every file: force it private.
    const { error } = await client.storage.updateBucket(bucket, { public: false });
    if (error) throw error;
  }
  ensured.add(bucket);
}

export async function uploadPrivate({ buffer, contentType, key, bucket = config.verificationBucket }) {
  const client = await clientFactory();
  await ensurePrivateBucket(client, bucket);
  const { error } = await client.storage.from(bucket).upload(key, buffer, { contentType, upsert: false });
  if (error) throw Object.assign(new Error("Document upload failed."), { status: 500 });
  return `private:${bucket}/${key}`;
}

export async function signedUrlFor(ref, ttl = SIGNED_URL_TTL_SECONDS) {
  const match = REF.exec(ref || "");
  if (!match) return null;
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

export const privateStorageAvailable = () => isSupabaseConfigured;
