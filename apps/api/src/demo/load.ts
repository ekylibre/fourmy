import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Sql } from "postgres";
import { hashPassword } from "better-auth/crypto";
import { accessModules, writableOnly, type AccessGrant } from "@fourmy/contracts";
import { capGrant, memberGrant } from "@fourmy/domain";
import { analyzeFixture, loadFixtureIn, shiftDemo, type DemoPosition } from "@fourmy/db";
import { API_KEY_PREFIX } from "../auth.js";
import { toStored } from "../repos/accesses.js";
import { applyUpserts } from "./upserts.js";
import { restoreRemoteSensing, setAsideRemoteSensing, type KeptRemoteSensing } from "./remote-sensing-keep.js";
import type { DemoBundle } from "./bundle.js";

/**
 * Chargement de la démo unifiée (lot W2.2, conception P-4, P-10) en une
 * transaction, avec un rôle propriétaire : la ferme de démo est supprimée
 * (cascade), la fixture décalée chargée, les positions copiées, puis les
 * comptes de la démo rattachés. Un échec laisse l'état précédent intact.
 *
 * Comptes (ref/farm.yml) : visiteur `owner` et ouvrier `worker` avec le mot
 * de passe public de la démo ; compte de service de Duke (Aiffel) sans mot de
 * passe, avec une clé d'API stable : son secret vient de l'environnement
 * (`FOURMY_DEMO_API_KEY`), seul son haché est enregistré, comme le fait
 * better-auth (SHA-256 en base64url).
 */
export type DemoLoadResult = {
  ref: string;
  version: string;
  farmId: string;
  today: string;
  delta: number;
  planned: number;
  counts: Record<string, number>;
  accounts: string[];
  apiKey: boolean;
  /** Télédétection gardée du chargement précédent (compteur Copernicus, images, indices). */
  remoteSensing: KeptRemoteSensing;
};

export class DemoLoadError extends Error {}

const DUKE_ACCESS_NAME = "Duke (assistant Aiffel)";
const KEY_START_LENGTH = 6;

/** Haché d'une clé d'API, identique à `defaultKeyHasher` de @better-auth/api-key. */
export const hashApiKey = (key: string) => createHash("sha256").update(key).digest("base64url");

/** Droits de la clé de Duke : tout en lecture, propositions là où l'API les ouvre, plafonnés par le rôle worker. */
export function dukeGrant(): AccessGrant {
  const requested: AccessGrant = { modules: Object.fromEntries(accessModules.map((m) => [m, "write"])), activities: "all" };
  return toStored(capGrant(memberGrant("worker"), writableOnly(requested)).grant);
}

export async function loadDemo(
  sql: Sql,
  bundle: DemoBundle,
  opts: { now?: Date; apiKey?: string | null } = {},
): Promise<DemoLoadResult> {
  const now = opts.now ?? new Date();
  const apiKey = opts.apiKey ?? null;
  if (apiKey && !apiKey.startsWith(API_KEY_PREFIX)) throw new DemoLoadError(`La clé de Duke doit commencer par ${API_KEY_PREFIX}.`);
  const shifted = shiftDemo(bundle.fixture, bundle.positions, now);
  const { fixture } = shifted;
  const farmId = fixture.meta.farmId;
  if (fixture.tables.farms?.[0]?.id !== farmId) throw new DemoLoadError("Fixture : la ferme ne correspond pas à meta.farmId.");
  // Hachage des mots de passe (scrypt) avant la transaction.
  const passwords = new Map<string, string>();
  for (const a of bundle.accounts) if (a.password) passwords.set(a.email, await hashPassword(a.password));

  const accounts: string[] = [];
  let remoteSensing: KeptRemoteSensing = { rows: {}, dropped: 0, imageBytes: 0 };
  const counts = await sql.begin(async (t) => {
    const tx = t as unknown as Sql;
    const aside = await setAsideRemoteSensing(tx, farmId);
    await tx`DELETE FROM farms WHERE id = ${farmId}`;
    await loadFixtureIn(tx, fixture);
    await copyPositions(tx, farmId, shifted.positions);
    const upserted = await applyUpserts(tx, fixture);
    remoteSensing = await restoreRemoteSensing(tx, aside.imageBytes);

    for (const a of bundle.accounts) {
      const email = a.email.toLowerCase();
      const [u] = await tx<{ id: string }[]>`
        INSERT INTO users (id, email, name, email_verified) VALUES (gen_random_uuid(), ${email}, ${a.name}, true)
        ON CONFLICT (email) DO UPDATE SET name = excluded.name, updated_at = now()
        RETURNING id`;
      const userId = u!.id;
      const hash = passwords.get(a.email);
      if (hash) {
        await tx`
          INSERT INTO auth_accounts (user_id, account_id, provider_id, password)
          VALUES (${userId}, ${userId}, 'credential', ${hash})
          ON CONFLICT (provider_id, account_id) DO UPDATE SET password = excluded.password, updated_at = now()`;
      }
      const role = a.role === "service" ? "worker" : a.role;
      await tx`INSERT INTO memberships (id, farm_id, user_id, role) VALUES (gen_random_uuid(), ${farmId}, ${userId}, ${role})`;
      accounts.push(email);
      if (a.role === "service") {
        // Une seule clé pour ce compte, et aucune autre ligne au même haché (compte recréé entre-temps) :
        // better-auth retrouve une clé par son haché seul.
        await tx`DELETE FROM auth_api_keys WHERE reference_id = ${userId} OR (${apiKey}::text IS NOT NULL AND key = ${apiKey ? hashApiKey(apiKey) : ""})`;
        if (apiKey) {
          const [k] = await tx<{ id: string }[]>`
            INSERT INTO auth_api_keys (id, config_id, name, start, reference_id, prefix, key, enabled, rate_limit_enabled,
                                       request_count, created_at, updated_at, metadata)
            VALUES (gen_random_uuid(), 'default', ${DUKE_ACCESS_NAME}, ${apiKey.slice(0, KEY_START_LENGTH)}, ${userId},
                    ${API_KEY_PREFIX}, ${hashApiKey(apiKey)}, true, false, 0, now(), now(), ${JSON.stringify({ farmId })})
            RETURNING id`;
          await tx`
            INSERT INTO farm_accesses (id, farm_id, kind, name, user_id, api_key_id, key_start, access_grant)
            VALUES (gen_random_uuid(), ${farmId}, 'api_key', ${DUKE_ACCESS_NAME}, ${userId}, ${k!.id},
                    ${apiKey.slice(0, KEY_START_LENGTH)}, ${tx.json(dukeGrant())})`;
        }
      }
    }

    // Contrôle : chaque ligne de la fixture est en base, et les comptes sont ceux attendus (après décalage).
    const got: Record<string, number> = {};
    for (const [table, expected] of Object.entries(fixture.meta.expected.counts)) {
      if (!/^[a-z_]+$/.test(table)) throw new DemoLoadError(`table invalide : ${table}`);
      const ids = (fixture.tables[table] ?? []).map((r) => r.id as string);
      const [{ n }] = (table === "positions"
        ? await tx.unsafe("SELECT count(*)::int AS n FROM positions WHERE farm_id = $1", [farmId])
        : await tx.unsafe(`SELECT count(*)::int AS n FROM ${table} WHERE id = ANY($1::uuid[])`, [ids] as never[])) as unknown as [{ n: number }];
      got[table] = n;
      if (n !== expected) throw new DemoLoadError(`Démo : ${table} compte ${n} lignes, ${expected} attendues.`);
    }
    // Lignes de `upserts` (siège, fiches sol) : chacune en base sous sa clé.
    for (const [table, { count }] of Object.entries(fixture.meta.upserts ?? {})) {
      got[table] = upserted[table] ?? 0;
      if (got[table] !== count) throw new DemoLoadError(`Démo : ${table} compte ${got[table]} lignes, ${count} attendues.`);
    }
    return got;
  });
  await analyzeFixture(sql, fixture);
  await sql`ANALYZE positions`;
  return {
    ref: bundle.ref, version: bundle.version, farmId, today: shifted.today, delta: shifted.delta, planned: shifted.planned,
    counts, accounts, apiKey: Boolean(apiKey), remoteSensing,
  };
}

/** Positions par COPY (la table n'a pas d'`id` : `loadFixture` ne sait pas la charger). */
export async function copyPositions(tx: Sql, farmId: string, positions: DemoPosition[]): Promise<void> {
  if (!positions.length) return;
  const writable = await tx.unsafe(
    "COPY positions (farm_id, binding_id, time, point, speed, heading, attrs) FROM STDIN WITH (FORMAT csv)",
  ).writable();
  const nul = (v: number | null) => (v === null ? "" : String(v));
  async function* rows() {
    for (const p of positions) {
      yield `${farmId},${p.binding_id},${p.time},SRID=4326;POINT(${p.lon} ${p.lat}),${nul(p.speed)},${nul(p.heading)},"{""working"": ${p.working}}"\n`;
    }
  }
  await pipeline(Readable.from(rows()), writable);
}
