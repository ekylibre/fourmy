import { sql } from "drizzle-orm";
import type { Database, Tx } from "@fourmy/db";
import { insertFarm } from "../repos/farms.js";
import { SSO_PROVIDER } from "../sso.js";
import type { DataMode } from "./sample.js";

/**
 * Comptes créés par billing (plateforme Ekylibre, contrat commun v1 ; docs/provisioning.md).
 *
 * Une ferme de billing devient une ferme Fourmy de même identifiant (`farms.id` = `farm_id`),
 * avec son titulaire comme responsable (`owner`). Le titulaire est un compte Keycloak : il est
 * relié par `(issuer, sub)` à un utilisateur Fourmy (`auth_accounts`, fournisseur `ekylibre`),
 * celui de même e-mail s'il existe déjà, sinon un utilisateur créé sans mot de passe. À sa
 * première connexion par Keycloak, better-auth retrouve ce lien.
 */

/** Fournisseur better-auth de la connexion Keycloak (sso.ts) : même nom des deux côtés. */
const EKYLIBRE_PROVIDER = SSO_PROVIDER;

export interface AccountCreate {
  idempotency_key: string;
  farm_id: string;
  holder: { issuer: string; sub: string; email: string; name?: string | null };
  farm?: { siret?: string | null; legal_name?: string | null; activities?: string[] };
  options?: string[];
  quotas?: Record<string, number>;
}

export interface AccountView {
  external_id: string;
  url: string;
  data_mode: DataMode;
}

export class ProvisioningConflict extends Error {}

const rows = async <T>(tx: Tx | Database, q: ReturnType<typeof sql>) => (await tx.execute(q)) as unknown as T[];

export function farmUrl(farmId: string): string {
  const base = (process.env.BETTER_AUTH_URL ?? process.env.PUBLIC_URL ?? "").replace(/\/$/, "");
  return `${base}/f/${farmId}`;
}

/** Utilisateur Fourmy du titulaire : par son lien Keycloak, sinon par son e-mail, sinon créé. */
async function holderUser(tx: Tx, holder: AccountCreate["holder"]): Promise<{ id: string; name: string | null; email: string }> {
  const email = holder.email.trim().toLowerCase();
  const [linked] = await rows<{ id: string; name: string | null; email: string }>(
    tx,
    sql`SELECT u.id, u.name, u.email FROM auth_accounts a JOIN users u ON u.id = a.user_id
        WHERE a.provider_id = ${EKYLIBRE_PROVIDER} AND a.account_id = ${holder.sub}`,
  );
  if (linked) return linked;
  // Un compte local de même adresse n'est le même titulaire que si son e-mail est vérifié (même
  // règle que la connexion, sso.ts) : sinon, qui l'a créé garderait l'accès à la ferme du titulaire.
  const [local] = await rows<{ email_verified: boolean }>(tx, sql`SELECT email_verified FROM users WHERE email = ${email}`);
  if (local && !local.email_verified) {
    throw new ProvisioningConflict("Un compte Fourmy à l'adresse non vérifiée porte déjà l'e-mail du titulaire : à traiter à la main.");
  }
  const [user] = await rows<{ id: string; name: string | null; email: string }>(
    tx,
    sql`INSERT INTO users (id, email, name, email_verified) VALUES (gen_random_uuid(), ${email}, ${holder.name?.trim() || null}, true)
        ON CONFLICT (email) DO UPDATE SET name = coalesce(users.name, excluded.name), updated_at = now()
        RETURNING id, name, email`,
  );
  await tx.execute(sql`
    INSERT INTO auth_accounts (user_id, account_id, provider_id) VALUES (${user!.id}, ${holder.sub}, ${EKYLIBRE_PROVIDER})
    ON CONFLICT (provider_id, account_id) DO NOTHING`);
  return user!;
}

/**
 * Crée la ferme (201) ou renvoie celle déjà créée pour la même clé ou le même `farm_id` (200).
 * Une clé déjà utilisée pour une autre ferme, ou une ferme Fourmy de même identifiant qui ne
 * vient pas de billing, est un conflit.
 */
export async function provisionAccount(db: Database, input: AccountCreate): Promise<{ created: boolean; account: AccountView }> {
  const name = input.farm?.legal_name?.trim() || input.holder.name?.trim() || input.holder.email;
  return db.transaction(async (tx) => {
    // Deux appels simultanés pour la même ferme : le second attend le premier.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`provisioning:${input.farm_id}`}))`);
    const [byKey] = await rows<{ farm_id: string }>(tx, sql`SELECT farm_id FROM provisioning_accounts WHERE idempotency_key = ${input.idempotency_key}`);
    if (byKey && byKey.farm_id !== input.farm_id) throw new ProvisioningConflict("Clé d'idempotence déjà utilisée pour une autre ferme.");
    const [existing] = await rows<{ data_mode: DataMode; provisioned: boolean }>(
      tx,
      sql`SELECT f.data_mode, p.farm_id IS NOT NULL AS provisioned FROM farms f
          LEFT JOIN provisioning_accounts p ON p.farm_id = f.id WHERE f.id = ${input.farm_id}`,
    );
    if (existing && !existing.provisioned) throw new ProvisioningConflict("Une ferme Fourmy porte déjà cet identifiant.");
    if (existing) return { created: false, account: { external_id: input.farm_id, url: farmUrl(input.farm_id), data_mode: existing.data_mode } };

    const owner = await holderUser(tx, input.holder);
    await tx.execute(sql`SELECT set_config('fourmy.farm_id', ${input.farm_id}, true)`);
    await insertFarm(tx, input.farm_id, owner, { name, siret: input.farm?.siret ?? null, legalName: input.farm?.legal_name ?? null }, null);
    // Ferme neuve de billing : vide, jusqu'à la première saisie, au premier import ou au jeu d'exemple (C-12).
    await tx.execute(sql`UPDATE farms SET data_mode = 'empty' WHERE id = ${input.farm_id}`);
    await tx.execute(sql`
      INSERT INTO provisioning_accounts (farm_id, idempotency_key, holder_issuer, holder_sub, options, quotas)
      VALUES (${input.farm_id}, ${input.idempotency_key}, ${input.holder.issuer}, ${input.holder.sub},
              ${JSON.stringify(input.options ?? [])}::jsonb, ${JSON.stringify(input.quotas ?? {})}::jsonb)`);
    return { created: true, account: { external_id: input.farm_id, url: farmUrl(input.farm_id), data_mode: "empty" } };
  });
}

export interface AccountState {
  status: "active" | "suspended";
  data_mode: DataMode;
  created_at: string;
  options: string[];
  quotas: Record<string, number>;
}

/** État d'une ferme créée par billing ; null si elle n'existe pas ou ne vient pas de billing. */
export async function accountState(db: Database, farmId: string): Promise<AccountState | null> {
  const [r] = await rows<{ status: AccountState["status"]; data_mode: AccountState["data_mode"]; created_at: Date; options: string[]; quotas: Record<string, number> }>(
    db,
    sql`SELECT f.status, f.data_mode, p.created_at, p.options, p.quotas
        FROM provisioning_accounts p JOIN farms f ON f.id = p.farm_id WHERE p.farm_id = ${farmId}`,
  );
  return r ? { ...r, created_at: new Date(r.created_at).toISOString() } : null;
}

export interface AccountPatch {
  status?: "active" | "suspended";
  options?: string[];
  quotas?: Record<string, number>;
}

/** Suspend, réactive ou change les options et quotas ; null si la ferme n'est pas de billing. */
export async function patchAccount(db: Database, farmId: string, patch: AccountPatch): Promise<AccountState | null> {
  const done = await db.transaction(async (tx) => {
    const [p] = await rows<{ farm_id: string }>(
      tx,
      sql`UPDATE provisioning_accounts SET
            options = coalesce(${patch.options ? JSON.stringify(patch.options) : null}::jsonb, options),
            quotas = coalesce(${patch.quotas ? JSON.stringify(patch.quotas) : null}::jsonb, quotas),
            updated_at = now()
          WHERE farm_id = ${farmId} RETURNING farm_id`,
    );
    if (!p) return false;
    if (patch.status) await tx.execute(sql`UPDATE farms SET status = ${patch.status}, updated_at = now() WHERE id = ${farmId}`);
    return true;
  });
  return done ? accountState(db, farmId) : null;
}

export interface AccountUsage {
  last_login_at: string | null;
  active_users_7d: number;
  active_users_30d: number;
  counters: { interventions: number; parcels: number; documents: number; imports: number };
  storage_bytes: number;
  last_export_at: string | null;
}

/** Place occupée, mise en cache une heure par ferme : la somme parcourt chaque table de la ferme. */
const storageCache = new Map<string, { bytes: number; at: number }>();
const STORAGE_TTL_MS = 3_600_000;

/** Somme des tailles des lignes de la ferme, dans toutes les tables ayant une colonne `farm_id`. */
async function storageBytes(db: Database, farmId: string): Promise<number> {
  const hit = storageCache.get(farmId);
  if (hit && Date.now() - hit.at < STORAGE_TTL_MS) return hit.bytes;
  const tables = await rows<{ table_name: string }>(
    db,
    sql`SELECT c.table_name FROM information_schema.columns c
        JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
        WHERE c.table_schema = 'public' AND c.column_name = 'farm_id' AND t.table_type = 'BASE TABLE'
        ORDER BY 1`,
  );
  let bytes = 0;
  for (const { table_name } of tables) {
    const [r] = await rows<{ b: string | null }>(
      db,
      sql`SELECT sum(pg_column_size(t.*))::bigint AS b FROM ${sql.identifier(table_name)} t WHERE t.farm_id = ${farmId}`,
    );
    bytes += Number(r?.b ?? 0);
  }
  storageCache.set(farmId, { bytes, at: Date.now() });
  return bytes;
}

/** Dernier export réussi de la ferme (demandé par billing ou nocturne). */
async function lastExportAt(db: Database, farmId: string): Promise<string | null> {
  const [r] = await rows<{ at: Date | null }>(db, sql`SELECT max(finished_at) AS at FROM provisioning_jobs WHERE farm_id = ${farmId} AND kind = 'export' AND state = 'done'`);
  return r?.at ? new Date(r.at).toISOString() : null;
}

/** Usage agrégé (M4), sans libellé ni montant (R4). */
export async function accountUsage(db: Database, farmId: string): Promise<AccountUsage> {
  const [s] = await rows<{ last_login_at: Date | null; d7: number; d30: number }>(
    db,
    sql`SELECT max(s.created_at) AS last_login_at,
               count(DISTINCT s.user_id) FILTER (WHERE s.updated_at >= now() - interval '7 days')::int AS d7,
               count(DISTINCT s.user_id) FILTER (WHERE s.updated_at >= now() - interval '30 days')::int AS d30
        FROM auth_sessions s JOIN memberships m ON m.user_id = s.user_id AND m.farm_id = ${farmId}`,
  );
  const [c] = await rows<AccountUsage["counters"]>(
    db,
    sql`SELECT (SELECT count(*) FROM interventions WHERE farm_id = ${farmId})::int AS interventions,
               (SELECT count(*) FROM land_parcels WHERE farm_id = ${farmId})::int AS parcels,
               (SELECT count(*) FROM regulatory_documents WHERE farm_id = ${farmId})::int AS documents,
               (SELECT count(*) FROM import_files WHERE farm_id = ${farmId})::int AS imports`,
  );
  return {
    last_login_at: s?.last_login_at ? new Date(s.last_login_at).toISOString() : null,
    active_users_7d: s?.d7 ?? 0,
    active_users_30d: s?.d30 ?? 0,
    counters: c!,
    storage_bytes: await storageBytes(db, farmId),
    last_export_at: await lastExportAt(db, farmId),
  };
}
