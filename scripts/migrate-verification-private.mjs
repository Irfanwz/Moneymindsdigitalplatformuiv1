// One-off: move verification documents that were stored with permanent PUBLIC links
// into the private bucket, rewrite doc_url to a private reference, and delete the public copy.
// Usage: node scripts/migrate-verification-private.mjs [--dry-run]
import dotenv from "dotenv";
dotenv.config();
const { config } = await import("../server/config.js");
const { uploadPrivate } = await import("../server/services/privateStorage.js");
const { createClient } = await import("@supabase/supabase-js");

const dry = process.argv.includes("--dry-run");
const client = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, { auth: { persistSession: false } });
const PUBLIC = /\/storage\/v1\/object\/public\/([^/]+)\/(.+)$/;

const { data: rows, error } = await client.from("profile_verifications").select("id,user_id,doc_url").like("doc_url", "http%");
if (error) throw error;
let moved = 0, skipped = 0;
for (const row of rows) {
  const match = PUBLIC.exec(row.doc_url);
  if (!match) { skipped++; continue; }
  const [, bucket, key] = match;
  console.log(`${dry ? "[dry-run] " : ""}${row.id}: ${bucket}/${key}`);
  if (dry) continue;
  const { data: blob, error: downloadError } = await client.storage.from(bucket).download(decodeURIComponent(key));
  if (downloadError) { console.error(`  download failed: ${downloadError.message}`); skipped++; continue; }
  const buffer = Buffer.from(await blob.arrayBuffer());
  const ref = await uploadPrivate({ buffer, contentType: blob.type || "application/octet-stream", key: `${row.user_id}/${decodeURIComponent(key).split("/").pop()}` });
  const update = await client.from("profile_verifications").update({ doc_url: ref }).eq("id", row.id);
  if (update.error) { console.error(`  database update failed: ${update.error.message}`); skipped++; continue; }
  await client.storage.from(bucket).remove([decodeURIComponent(key)]);
  moved++;
}
console.log(`Done. moved=${moved} skipped=${skipped}${dry ? " (dry run)" : ""}`);
