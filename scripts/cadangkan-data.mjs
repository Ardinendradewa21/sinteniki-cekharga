/**
 * Cadangan data produksi ke luar Supabase (paket gratis tidak punya backup
 * otomatis). Hanya membaca produksi.
 *
 *   node --env-file=<.env.local> scripts/cadangkan-data.mjs <folder> [--uji-pulih]
 *
 * Isi folder:
 *   database/<waktu>.dump   pg_dump format custom: skema `public`, `system` (fungsi pemicu), riwayat migrasi
 *   database/<waktu>.json   jumlah baris per tabel, dari snapshot yang sama
 *   storage/<bucket>/...    berkas Storage; hanya yang baru yang diunduh
 *
 * Tidak ikut: skema `auth` (hash sandi, token) dan Vault. Akun staf dibuat ulang
 * dengan scripts/create-admin.mjs. Isi cadangan tetap memuat email staf dan
 * kontak pengiklan, jadi jangan ditaruh di repo atau artifact GitHub (publik).
 *
 * --uji-pulih memulihkan dump itu ke Postgres sementara di komputer ini, lalu
 * membandingkan jumlah baris tiap tabel. Postgres sementara dihapus sesudahnya.
 *
 * Butuh pg_dump versi 17 ke atas. Bila tidak ada di PATH, isi PG_BIN.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";

import { createClient } from "@supabase/supabase-js";

const KEEP_DUMPS = 30;
const DOWNLOADS = 6;
const TIMEOUT_MS = 5 * 60_000;
const DUMP_NAME = /^\d{4}-\d{2}-\d{2}_\d{4}\.(dump|json)$/;

const target = process.argv[2] && !process.argv[2].startsWith("--") ? resolve(process.argv[2]) : null;
const testRestore = process.argv.includes("--uji-pulih");
const { SUPABASE_DB_URL, SUPABASE_URL, SUPABASE_SECRET_KEY, PG_BIN } = process.env;
if (!target) throw new Error("Folder tujuan wajib diisi.");
if (!SUPABASE_DB_URL || !SUPABASE_URL || !SUPABASE_SECRET_KEY) {
  throw new Error("SUPABASE_DB_URL, SUPABASE_URL, dan SUPABASE_SECRET_KEY wajib ada di env.");
}

const bin = (name) => (PG_BIN ? join(PG_BIN, name) : name);

// Kredensial lewat env, bukan argumen: argumen proses bisa dibaca program lain.
const url = new URL(SUPABASE_DB_URL);
const productionEnv = {
  ...process.env,
  PGHOST: url.hostname,
  PGPORT: url.port || "5432",
  PGUSER: decodeURIComponent(url.username),
  PGPASSWORD: decodeURIComponent(url.password),
  PGDATABASE: url.pathname.slice(1) || "postgres",
  PGSSLMODE: "require",
  PGCLIENTENCODING: "UTF8",
};

function run(name, args, env, input) {
  const result = spawnSync(bin(name), args, { env, input, encoding: "utf8", timeout: TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw new Error(`${name}: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${name} gagal (${result.status}): ${result.stderr.trim().slice(0, 1500)}`);
  return result.stdout;
}

const COUNT_SQL = `select json_object_agg(n, c) from (
  select format('%I.%I', schemaname, tablename) n,
    (xpath('/row/c/text()', query_to_xml(format('select count(*) c from %I.%I', schemaname, tablename), false, true, '')))[1]::text::int c
  from pg_tables where schemaname in ('public', 'supabase_migrations')) t`;

/** Transaksi yang ditahan terbuka, supaya dump dan jumlah baris berasal dari saat yang sama. */
async function openSnapshot() {
  const psql = spawn(bin("psql"), ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"], { env: productionEnv });
  let output = "";
  let errors = "";
  psql.stderr.on("data", (chunk) => (errors += chunk));
  psql.stdin.write(
    `begin isolation level repeatable read read only;
select 'SNAPSHOT ' || pg_export_snapshot();
select 'COUNTS ' || (${COUNT_SQL})::text;
select 'FILES ' || coalesce(json_agg(json_build_object('bucket', bucket_id, 'name', name, 'size', (metadata->>'size')::bigint)), '[]')::text from storage.objects;
\\echo SELESAI
`
  );
  await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error("psql tidak menjawab dalam 60 detik.")), 60_000);
    psql.on("error", fail);
    psql.on("exit", () => fail(new Error(`psql berhenti: ${errors.trim().slice(0, 500)}`)));
    psql.stdout.on("data", (chunk) => {
      output += chunk;
      if (!/^SELESAI/m.test(output)) return;
      clearTimeout(timer);
      done();
    });
  }).catch((cause) => {
    psql.kill();
    throw cause;
  });
  const read = (label) => output.match(new RegExp(`^${label} (.*)$`, "m"))[1].trim();
  return {
    id: read("SNAPSHOT"),
    counts: JSON.parse(read("COUNTS")),
    files: JSON.parse(read("FILES")),
    close: () => psql.stdin.end("rollback;\n"),
  };
}

async function backupStorage(files) {
  const storage = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, { auth: { persistSession: false } }).storage;
  const root = join(target, "storage");
  const pending = [];
  for (const file of files) {
    const path = resolve(root, file.bucket, file.name);
    if (!path.startsWith(root + sep)) throw new Error(`Nama berkas storage tidak wajar: ${file.name}`);
    if (!existsSync(path) || statSync(path).size !== file.size) pending.push({ ...file, path });
  }
  const failed = [];
  const queue = [...pending];
  await Promise.all(
    Array.from({ length: DOWNLOADS }, async () => {
      for (let file = queue.shift(); file; file = queue.shift()) {
        const { data, error } = await storage.from(file.bucket).download(file.name);
        const bytes = data ? Buffer.from(await data.arrayBuffer()) : null;
        if (error || bytes.length !== file.size) {
          failed.push(`${file.bucket}/${file.name}: ${error?.message ?? "ukuran berbeda"}`);
          continue;
        }
        mkdirSync(dirname(file.path), { recursive: true });
        writeFileSync(`${file.path}.tmp`, bytes);
        renameSync(`${file.path}.tmp`, file.path);
      }
    })
  );
  return { total: files.length, downloaded: pending.length - failed.length, failed };
}

const freePort = () =>
  new Promise((done, fail) => {
    const server = createServer().once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });

/** Pulihkan dump ke Postgres sementara dan kembalikan tabel yang jumlah barisnya berbeda. */
async function verifyRestore(dump, expected) {
  const work = mkdtempSync(join(tmpdir(), "cekharga-uji-pulih-"));
  const data = join(work, "data");
  const env = { ...process.env, PGHOST: "127.0.0.1", PGPORT: String(await freePort()), PGUSER: "postgres", PGDATABASE: "postgres", PGCLIENTENCODING: "UTF8" };
  let started = false;
  try {
    run("initdb", ["-D", data, "-U", "postgres", "-A", "trust", "-E", "UTF8", "--no-locale", "--no-sync"], env);
    // stdio diabaikan: di Windows, server mewarisi pipa dan spawnSync tidak pernah selesai.
    const start = spawnSync(bin("pg_ctl"), ["-D", data, "-w", "-l", join(work, "log"), "-o", `-p ${env.PGPORT} -h 127.0.0.1`, "start"], { env, stdio: "ignore", timeout: 60_000 });
    if (start.status !== 0) throw new Error(`Postgres sementara gagal menyala: ${readFileSync(join(work, "log"), "utf8").slice(-500)}`);
    started = true;
    const sql = (text) => run("psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"], env, text);
    const restore = (section) => run("pg_restore", ["--no-owner", "--exit-on-error", `--section=${section}`, "-d", "postgres", dump], env);
    // Yang di Supabase sudah tersedia: peran, ekstensi, dan tabel akun.
    sql(`drop schema public;
create role anon; create role authenticated; create role service_role; create role supabase_admin;
create schema extensions; create extension pgcrypto schema extensions; create extension "uuid-ossp" schema extensions;
create schema auth; create table auth.users (id uuid primary key);`);
    // Postgres Supabase menandai kolom dengan opsi internal pg_attver yang ditolak
    // Postgres lain, jadi barisnya dibuang dari definisi tabel.
    const schema = run("pg_restore", ["--no-owner", "--section=pre-data", "-f", "-", dump], env);
    sql(schema.replace(/^ALTER TABLE ONLY \S+ ALTER COLUMN \S+ SET \(pg_attver=\d+\);\r?$/gm, ""));
    restore("data");
    // Akun tidak ikut dicadangkan; isi id-nya saja supaya foreign key bisa diperiksa.
    const references = JSON.parse(
      sql(`select coalesce(json_agg(json_build_object('t', t, 'c', c)), '[]') from (
        select format('%I.%I', table_schema, table_name) t, column_name c from information_schema.columns
        where table_schema = 'public' and udt_name = 'uuid'
          and (table_name, column_name) in (('admin_audit','actor_id'),('admin_users','user_id'),('import_batches','created_by'),('creatives','reviewed_by'),
            ('scrape_sessions','created_by'),('scrape_jobs','created_by'),('compare_pairs','created_by'),('review_candidates','decided_by'))) x`)
    );
    sql(references.map(({ t, c }) => `insert into auth.users select distinct ${c} from ${t} where ${c} is not null on conflict do nothing;`).join("\n"));
    restore("post-data");
    const actual = JSON.parse(sql(COUNT_SQL));
    return Object.keys({ ...expected, ...actual }).filter((table) => expected[table] !== actual[table]).map((table) => `${table}: ${expected[table]} di produksi, ${actual[table]} setelah pulih`);
  } finally {
    if (started) spawnSync(bin("pg_ctl"), ["-D", data, "-m", "immediate", "-w", "stop"], { env, stdio: "ignore", timeout: 60_000 });
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }
}

const folder = join(target, "database");
mkdirSync(folder, { recursive: true });
// "sv" menghasilkan YYYY-MM-DD HH:mm; waktu WIB.
const stamp = new Date().toLocaleString("sv", { timeZone: "Asia/Jakarta", dateStyle: "short", timeStyle: "short" }).replace(" ", "_").replace(":", "");
const dump = join(folder, `${stamp}.dump`);

const snapshot = await openSnapshot();
try {
  run("pg_dump", ["-Fc", "--schema=public", "--schema=system", "--schema=supabase_migrations", `--snapshot=${snapshot.id}`, "-f", `${dump}.tmp`], productionEnv);
} catch (cause) {
  rmSync(`${dump}.tmp`, { force: true });
  throw cause;
} finally {
  snapshot.close();
}
renameSync(`${dump}.tmp`, dump);
writeFileSync(dump.replace(/\.dump$/, ".json"), JSON.stringify(snapshot.counts, null, 1));
const rows = Object.values(snapshot.counts).reduce((sum, count) => sum + count, 0);
console.log(`database: ${Object.keys(snapshot.counts).length} tabel, ${rows} baris, ${Math.round(statSync(dump).size / 1024)} kB (${stamp}.dump)`);

const storage = await backupStorage(snapshot.files);
console.log(`storage: ${storage.total} berkas, ${storage.downloaded} baru diunduh, ${storage.failed.length} gagal`);
for (const line of storage.failed) console.error(`  ${line}`);

let restored = true;
if (testRestore) {
  const differences = await verifyRestore(dump, snapshot.counts);
  restored = differences.length === 0;
  console.log(restored ? "uji pulih: lulus, jumlah baris semua tabel sama" : `uji pulih: ${differences.length} tabel berbeda`);
  for (const line of differences) console.error(`  ${line}`);
}

// Dump lama dibuang hanya setelah dump baru jadi. Berkas storage tidak pernah dibuang.
const stamps = [...new Set(readdirSync(folder).filter((f) => DUMP_NAME.test(f)).map((f) => f.split(".")[0]))].sort();
for (const old of stamps.slice(0, -KEEP_DUMPS)) for (const ext of ["dump", "json"]) rmSync(join(folder, `${old}.${ext}`), { force: true });

process.exitCode = storage.failed.length === 0 && restored ? 0 : 1;
