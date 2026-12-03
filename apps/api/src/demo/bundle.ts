import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join, normalize } from "node:path";
import { tmpdir } from "node:os";
import { gunzipSync } from "node:zlib";
import { parse as parseYaml } from "yaml";
import type { DemoFixture, DemoPosition } from "@fourmy/db";

/**
 * Jeu de démo unifié (ekylibre/demo-data, conception §5) : archive d'une
 * étiquette GitHub, ou dossier local d'un clone. Seuls `demo-data.yml`,
 * `ref/` et `fourmy/` sont lus ; chaque fichier est vérifié par la somme
 * SHA-256 du manifeste, et un format inconnu est refusé.
 */
export const DEMO_FORMAT = "fourmy-fixture/1";
export const DEMO_FIXTURE = "gaec-joulin.json";
const KEPT = ["demo-data.yml", "ref/", "fourmy/"];

export type DemoAccount = { email: string; name: string; role: "owner" | "worker" | "service"; password: string | null };

export type DemoBundle = {
  /** Étiquette ou chemin d'origine. */
  ref: string;
  /** Version du manifeste (`2026.12.0`). */
  version: string;
  fixture: DemoFixture;
  positions: DemoPosition[];
  accounts: DemoAccount[];
};

type Manifest = { version: string; contents: Record<string, { path: string; format: string; sha256: Record<string, string> }> };

export class DemoBundleError extends Error {}

/** Dépôt GitHub et dossier de cache (variables d'environnement). */
export const demoRepo = () => process.env.FOURMY_DEMO_REPO ?? "ekylibre/demo-data";
export const demoCacheDir = () => process.env.FOURMY_DEMO_CACHE_DIR ?? join(tmpdir(), "fourmy-demo");

const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

/** Lit et vérifie un jeu déjà extrait (dossier racine de demo-data). */
export async function readBundle(dir: string, ref: string): Promise<DemoBundle> {
  const read = (rel: string) => readFile(join(dir, rel));
  const manifest = parseYaml((await read("demo-data.yml")).toString("utf8")) as Manifest;
  for (const part of ["fourmy", "ref"]) {
    const c = manifest.contents?.[part];
    if (!c) throw new DemoBundleError(`demo-data.yml : partie « ${part} » absente.`);
    if (part === "fourmy" && c.format !== DEMO_FORMAT) {
      throw new DemoBundleError(`Format ${c.format} non pris en charge (attendu : ${DEMO_FORMAT}) : mettre Fourmy à jour.`);
    }
    for (const [rel, sum] of Object.entries(c.sha256)) {
      const got = sha256(await read(join(c.path, rel)).catch(() => Buffer.from("")));
      if (got !== sum) throw new DemoBundleError(`Somme de contrôle fausse pour ${c.path}${rel}.`);
    }
  }
  const fixture = JSON.parse((await read(join("fourmy", DEMO_FIXTURE))).toString("utf8")) as DemoFixture;
  if (fixture.meta.format !== DEMO_FORMAT) throw new DemoBundleError(`Fixture au format ${fixture.meta.format}.`);
  const positions = parsePositions((await read(join("fourmy", fixture.meta.positionsFile))).toString("utf8"));
  const farm = parseYaml((await read("ref/farm.yml")).toString("utf8")) as { accounts: DemoAccount[] };
  return { ref, version: manifest.version, fixture, positions, accounts: farm.accounts };
}

/** `positions.csv` (en-tête binding_id,time,lon,lat,speed,heading,working). */
export function parsePositions(text: string): DemoPosition[] {
  const [header, ...lines] = text.split("\n").filter(Boolean);
  if (header !== "binding_id,time,lon,lat,speed,heading,working") throw new DemoBundleError("positions.csv : en-tête inattendu.");
  const num = (v: string | undefined) => (v === undefined || v === "" ? null : Number(v));
  return lines.map((l) => {
    const [binding_id, time, lon, lat, speed, heading, working] = l.split(",");
    return { binding_id: binding_id!, time: time!, lon: Number(lon), lat: Number(lat), speed: num(speed), heading: num(heading), working: working === "true" };
  });
}

/**
 * Fichiers d'une archive tar (ustar, en-têtes pax et noms longs GNU), sans le
 * premier dossier (`demo-data-<étiquette>/`), limités à `keep`.
 */
export function untar(archive: Buffer, keep: string[] = KEPT): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  let offset = 0;
  let longName: string | null = null;
  const str = (b: Buffer) => b.toString("utf8").replace(/\0.*$/s, "");
  while (offset + 512 <= archive.length) {
    const header = archive.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;
    const size = parseInt(str(header.subarray(124, 136)).trim() || "0", 8);
    const type = String.fromCharCode(header[156]!);
    const prefix = str(header.subarray(345, 500));
    let name = longName ?? (prefix ? `${prefix}/${str(header.subarray(0, 100))}` : str(header.subarray(0, 100)));
    const body = archive.subarray(offset + 512, offset + 512 + size);
    offset += 512 + Math.ceil(size / 512) * 512;
    if (type === "x") {
      const path = /\d+ path=([^\n]*)\n/.exec(body.toString("utf8"))?.[1];
      longName = path ?? null;
      continue;
    }
    if (type === "L") {
      longName = str(body);
      continue;
    }
    longName = null;
    if (type !== "0" && type !== "\0") continue;
    name = name.split("/").slice(1).join("/");
    if (normalize(name) !== name || name.startsWith("/") || name.includes("..")) continue;
    if (keep.some((k) => name === k || (k.endsWith("/") && name.startsWith(k)))) files.set(name, Buffer.from(body));
  }
  return files;
}

type Fetch = typeof fetch;

/** Étiquette de la dernière version publiée (`latest`) ou l'étiquette donnée. */
export async function resolveRef(ref: string, fetchImpl: Fetch = fetch): Promise<string> {
  if (ref !== "latest") return ref;
  const res = await fetchImpl(`https://api.github.com/repos/${demoRepo()}/releases/latest`, {
    headers: { accept: "application/vnd.github+json", "user-agent": "fourmy-demo" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new DemoBundleError(`Dernière version de ${demoRepo()} introuvable (HTTP ${res.status}).`);
  return ((await res.json()) as { tag_name: string }).tag_name;
}

/**
 * Télécharge l'archive d'une étiquette (`codeload.github.com`), l'extrait dans
 * le cache (un dossier par étiquette, réutilisé) et la vérifie.
 */
export async function fetchBundle(ref: string, opts: { fetchImpl?: Fetch; baseUrl?: string } = {}): Promise<DemoBundle> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const tag = await resolveRef(ref, fetchImpl);
  if (!/^[\w.-]{1,64}$/.test(tag)) throw new DemoBundleError(`Étiquette invalide : ${tag}`);
  const dir = join(demoCacheDir(), tag);
  const cached = await readdir(dir).catch(() => null);
  if (cached?.includes("demo-data.yml")) {
    try {
      return await readBundle(dir, tag);
    } catch {
      await rm(dir, { recursive: true, force: true });
    }
  }
  const base = opts.baseUrl ?? `https://codeload.github.com/${demoRepo()}/tar.gz/refs/tags`;
  const res = await fetchImpl(`${base}/${tag}`, { signal: AbortSignal.timeout(300_000) });
  if (!res.ok) throw new DemoBundleError(`Archive ${demoRepo()}@${tag} : HTTP ${res.status}.`);
  const files = untar(gunzipSync(Buffer.from(await res.arrayBuffer())));
  if (!files.has("demo-data.yml")) throw new DemoBundleError(`Archive ${demoRepo()}@${tag} : demo-data.yml absent.`);
  const staging = `${dir}.${process.pid}.tmp`;
  await rm(staging, { recursive: true, force: true });
  for (const [rel, content] of files) {
    await mkdir(join(staging, rel, ".."), { recursive: true });
    await writeFile(join(staging, rel), content);
  }
  const bundle = await readBundle(staging, tag);
  await rm(dir, { recursive: true, force: true });
  await mkdir(demoCacheDir(), { recursive: true });
  await rename(staging, dir);
  return bundle;
}
