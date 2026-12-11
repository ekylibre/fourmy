#!/usr/bin/env node
/**
 * Contrôle de la documentation utilisateur (doc/support, fiches FY-xx lues par
 * l'agent de support Hermes) : en-têtes YAML, identifiants, sommaires,
 * renvois, liens, longueur, et noms à ne jamais publier.
 *
 * La liste des noms bannis (fermes, personnes, concurrents) ne vit pas dans le
 * dépôt, qui est public : son chemin est donné par FOURMY_DOC_DENYLIST (un nom
 * par ligne, # pour un commentaire). Sans elle, ce contrôle est sauté.
 *
 *   node scripts/check-doc-support.mjs [dossier]   (défaut : doc/support)
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = resolve(ROOT, process.argv[2] ?? "doc/support");

const REQUIRED = ["id", "titre", "produit", "mots_cles", "statut", "verifie_le"];
const STATUTS = ["brouillon", "publie"];
const FILIERES = ["grandes_cultures", "vigne", "elevage", "maraichage"];
const ROLES = ["owner", "worker", "reader"];
const MAX_WORDS = 700;

const errors = [];
const warnings = [];
const rel = (p) => relative(ROOT, p);
const fail = (file, msg) => errors.push(`${rel(file)} : ${msg}`);
const warn = (file, msg) => warnings.push(`${rel(file)} : ${msg}`);

/** En-tête YAML simple : `clé: valeur` et listes `[a, b]` sur une ligne. */
function frontMatter(text) {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!m) return null;
  const fields = {};
  for (const line of m[1].split("\n")) {
    const kv = /^([a-z_]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const raw = kv[2].trim();
    fields[kv[1]] = raw.startsWith("[") && raw.endsWith("]")
      ? raw.slice(1, -1).split(",").map((s) => s.trim()).filter(Boolean)
      : raw;
  }
  return { fields, body: text.slice(m[0].length) };
}

/** Mots d'une fiche, sans les images ni les adresses des liens. */
function wordCount(body) {
  const text = body
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\]\([^)]*\)/g, "]")
    .replace(/[|#*`>_-]/g, " ");
  return text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

const fold = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith(".md") ? [p] : [];
  });
}

if (!existsSync(DIR)) {
  console.error(`Dossier introuvable : ${rel(DIR)}`);
  process.exit(1);
}

const files = walk(DIR);
const sheets = files.filter((f) => /^FY-\d{2}-.+\.md$/.test(basename(f)));
const themeIndexes = files.filter((f) => basename(f) === "README.md" && dirname(f) !== DIR);

// Identifiants prévus dans les sommaires de thème (lignes « | FY-xx | … | … | »).
const planned = new Map();
for (const index of themeIndexes) {
  for (const row of readFileSync(index, "utf8").matchAll(/^\|\s*(FY-\d{2})\s*\|[^|]*\|\s*(.*?)\s*\|\s*$/gm)) {
    if (planned.has(row[1])) fail(index, `${row[1]} figure dans deux sommaires`);
    planned.set(row[1], { index, cell: row[2] });
  }
}

// Fiches : en-tête, identifiant, sommaire, longueur.
const written = new Map();
for (const file of sheets) {
  const fm = frontMatter(readFileSync(file, "utf8"));
  if (!fm) {
    fail(file, "en-tête YAML manquant");
    continue;
  }
  const { fields, body } = fm;
  for (const k of REQUIRED) if (!fields[k] || (Array.isArray(fields[k]) && fields[k].length === 0)) fail(file, `champ « ${k} » manquant`);
  if (fields.produit && fields.produit !== "fourmy") fail(file, `produit « ${fields.produit} » : « fourmy » attendu`);
  if (fields.statut && !STATUTS.includes(fields.statut)) fail(file, `statut « ${fields.statut} » : ${STATUTS.join(" ou ")}`);
  if (fields.verifie_le && !/^\d{4}-\d{2}-\d{2}$/.test(fields.verifie_le)) fail(file, `verifie_le « ${fields.verifie_le} » : date AAAA-MM-JJ attendue`);
  if (fields.mots_cles && !Array.isArray(fields.mots_cles)) fail(file, "mots_cles : liste [a, b] attendue");
  for (const [k, allowed] of [["filieres", FILIERES], ["roles", ROLES]]) {
    if (fields[k] === undefined) continue;
    const list = Array.isArray(fields[k]) ? fields[k] : [fields[k]];
    for (const v of list) if (!allowed.includes(v)) fail(file, `${k} « ${v} » : ${allowed.join(", ")}`);
  }
  const id = fields.id;
  if (id && !basename(file).startsWith(`${id}-`)) fail(file, `id ${id} ne correspond pas au nom du fichier`);
  if (id && written.has(id)) fail(file, `id ${id} déjà pris par ${rel(written.get(id))}`);
  if (id) written.set(id, file);
  if ((body.split("\n").find((l) => l.trim()) ?? "").trim() !== "## Résumé") fail(file, "la fiche doit commencer par « ## Résumé »");
  const words = wordCount(body);
  if (words > MAX_WORDS) fail(file, `${words} mots (au plus ${MAX_WORDS}) : découper la fiche`);
  const entry = id && planned.get(id);
  if (id && !entry) fail(file, `${id} absent des sommaires de thème`);
  else if (entry) {
    if (dirname(entry.index) !== dirname(file)) fail(file, `${id} est au sommaire de ${rel(entry.index)}, pas de ce dossier`);
    if (!entry.cell.includes(`(${basename(file)})`)) fail(entry.index, `${id} : lien vers ${basename(file)} attendu dans la colonne Fiche`);
  }
}

// Lignes de sommaire qui pointent vers une fiche absente.
for (const [id, { index, cell }] of planned) {
  const link = /\(([^)]+\.md)\)/.exec(cell);
  if (link && !existsSync(join(dirname(index), link[1]))) fail(index, `${id} : ${link[1]} introuvable`);
}

// Noms bannis : liste hors du dépôt.
const denylist = process.env.FOURMY_DOC_DENYLIST;
let banned = [];
if (denylist && existsSync(denylist)) {
  banned = readFileSync(denylist, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map(fold);
} else {
  warnings.push(`noms bannis non contrôlés : FOURMY_DOC_DENYLIST ${denylist ? `introuvable (${denylist})` : "non défini"}`);
}

// Renvois FY-xx, liens, images et noms bannis, dans toutes les pages.
for (const file of files) {
  const text = readFileSync(file, "utf8");
  const isIndex = basename(file) === "README.md";
  for (const [, ref] of text.matchAll(/\b(FY-\d{2})\b/g)) {
    if (written.has(ref) || ref === "FY-00") continue;
    if (planned.has(ref)) {
      if (!isIndex) warn(file, `renvoi vers ${ref}, pas encore rédigée`);
    } else fail(file, `renvoi vers ${ref}, qui n'existe dans aucun sommaire`);
  }
  for (const [, target] of text.matchAll(/!?\[[^\]]*\]\(([^)\s]+)\)/g)) {
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    if (!existsSync(join(dirname(file), decodeURI(target.split("#")[0])))) fail(file, `lien ou image introuvable : ${target}`);
  }
  for (const [, alt] of text.matchAll(/!\[([^\]]*)\]\(/g)) if (!alt.trim()) fail(file, "image sans texte alternatif");
  const folded = fold(text);
  for (const name of banned) if (folded.includes(name)) fail(file, "contient un nom de la liste des noms bannis");
}

const todo = [...planned.keys()].filter((id) => !written.has(id));
for (const w of warnings) console.warn(`avertissement  ${w}`);
for (const e of errors) console.error(`erreur  ${e}`);
console.log(`doc/support : ${written.size} fiche(s) rédigée(s), ${todo.length} à rédiger, ${errors.length} erreur(s), ${warnings.length} avertissement(s).`);
process.exit(errors.length ? 1 : 0);
