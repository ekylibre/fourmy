import type { MultiPolygon, Point, Polygon } from "geojson";
import type { TreatmentPurpose } from "@fourmy/contracts";

/**
 * Modèle commun des imports (claudedocs/conception_import_onboarding.md §4) :
 * ce que chaque lecteur (DAPLOS, Geofolia, TelePAC) tire d'un fichier,
 * identique quel que soit le format. Géométries en GeoJSON WGS 84. Aucun
 * identifiant Fourmy ici : le rapprochement avec la ferme se fait ensuite,
 * dans l'API, par les clés source.
 */

export const IMPORT_FORMATS = ["daplos", "geofolia", "telepac", "cvi"] as const;
export type ImportFormat = (typeof IMPORT_FORMATS)[number];

export interface ImportBundle {
  format: ImportFormat;
  /** Logiciel et version d'origine (« Geofolia 26.2.48.0 »), émetteur DAPLOS. */
  producedBy: string | null;
  exportedAt: string | null;
  farm: BundleFarm;
  /** Campagnes (années de récolte) couvertes. */
  campaigns: number[];
  /** Parcelles culturales (Geofolia, DAPLOS), ou parcelles PAC (TelePAC seul). */
  parcels: BundleParcel[];
  /** Cultures des campagnes précédentes (N-1…N-5). */
  history: BundleHistoryCrop[];
  /** Îlots et parcelles PAC (TelePAC). */
  capRefs: BundleCapRef[];
  /** Éléments non agricoles déclarés : SNA, ZDH (TelePAC). */
  landscape: BundleLandscapeFeature[];
  articles: BundleArticle[];
  people: BundlePerson[];
  /** Un couple intervention × parcelle : l'unité commune aux formats. */
  workUnits: BundleWorkUnit[];
  /** Plantations de vigne (CVI), une par ligne du fichier. */
  vinePlantings: BundleVinePlanting[];
  /** Ce que le fichier contient et que Fourmy n'importe pas (volailles, aides…). */
  notImported: { kind: string; label: string; count: number }[];
  warnings: BundleWarning[];
  /** Déclaration PAC complète (TelePAC), pour l'aller-retour (lot PA2). */
  capDeclaration?: BundleCapDeclaration | null;
}

/**
 * Ce que Fourmy ne lit pas d'un nœud XML (principe P3,
 * claudedocs/conception_pac.md) : tous ses attributs, et le XML de chacun de
 * ses enfants non lus avec son rang parmi les enfants. L'écriture du dossier
 * les remet à leur place.
 */
export interface CapRaw {
  attrs: Record<string, string>;
  unread: { at: number; xml: string }[];
}

/**
 * Déclaration PAC lue d'un dossier TelePAC. Géométries en WGS 84 (`shape`)
 * et dans leurs coordonnées Lambert 93 d'origine (`shapeL93`, EPSG:2154).
 */
export interface BundleCapDeclaration {
  year: number;
  pacage: string | null;
  xsd: string | null;
  raw: { producer: CapRaw; rpg: CapRaw };
  islets: BundleCapIslet[];
  landscape: BundleCapLandscapeItem[];
}

export interface BundleCapIslet {
  number: number;
  /** Numéro de l'îlot de référence, 12 chiffres. */
  reference: string | null;
  commune: string | null;
  shape: MultiPolygon | null;
  shapeL93: MultiPolygon | null;
  raw: CapRaw;
  parcels: BundleCapParcel[];
}

export interface BundleCapParcel {
  number: number;
  /** Clé de la parcelle du bundle (« îlot/parcelle »). */
  key: string;
  cropCode: string | null;
  precision: string | null;
  secondaryCode: string | null;
  seedProduction: boolean;
  iae: boolean;
  noPhyto: boolean;
  attachedNumber: number | null;
  interRow: string | null;
  declaredAreaM2: number | null;
  shape: MultiPolygon | null;
  shapeL93: MultiPolygon | null;
  raw: { parcel: CapRaw; descriptif: CapRaw; culture: CapRaw };
}

export interface BundleCapLandscapeItem {
  kind: "sna" | "zdh";
  ref: string | null;
  creationRef: string | null;
  category: string | null;
  type: string | null;
  widthM: number | null;
  density: string | null;
  geometry: Polygon | MultiPolygon | Point;
  geometryL93: Polygon | MultiPolygon | Point;
  raw: CapRaw;
}

export interface BundleAddress {
  line1?: string;
  line2?: string;
  postalCode?: string;
  city?: string;
  country?: string;
}

export interface BundleFarm {
  siret: string | null;
  pacage: string | null;
  name: string | null;
  email: string | null;
  address: BundleAddress | null;
  /** Numéro CVI (casier viticole informatisé), 10 caractères. */
  cvi?: string | null;
}

/**
 * Une plantation du CVI (claudedocs/conception_vigne.md §4.1) : une ligne de
 * la fiche de compte, la référence cadastrale déjà normalisée. Surfaces en m²,
 * écartements en cm, dates ISO ; null quand le CVI ne dit rien.
 */
export interface BundleVinePlanting {
  /** Numéro de ligne dans le fichier (en-tête = 1), pour les messages. */
  line: number;
  /** Référence cadastrale normalisée : 17999-000-ZB-0045. */
  cadastralRef: string;
  /** Identifiant cadastral de l'IGN : 17999000ZB0045. */
  idu: string;
  insee: string;
  prefix: string;
  section: string;
  number: string;
  /** Contenance de la parcelle cadastrale entière. */
  cadastralAreaM2: number | null;
  commune: string | null;
  locality: string | null;
  /** Numéro d'ordre de la plantation dans la parcelle (00001). */
  orderNo: string;
  areaM2: number;
  plantedOn: string | null;
  plantingCampaign: string | null;
  varietyCode: string | null;
  varietyLabel: string;
  color: string | null;
  rootstockCode: string | null;
  rootstockLabel: string | null;
  productCode: string | null;
  productLabel: string | null;
  cru: string | null;
  plantSpacingCm: number | null;
  rowSpacingCm: number | null;
  motive: string | null;
  /** Service gestionnaire des Douanes. */
  office: string | null;
}

export interface BundleCrop {
  /** Code espèce AgroEDI (table 18), éventuellement combiné (« ZDUZLT »). */
  aeeCode: string | null;
  /** Complément (table 37), période de semis (table 30), usage final (table 17). */
  aeeComplement: string | null;
  aeeSowingPeriod: string | null;
  aeeUsage: string | null;
  /** Code culture PAC (« PTR »), TelePAC. */
  capCode: string | null;
  /** Précision du code culture PAC (« 001 ») et code d'inter-rang (vigne, vergers), TelePAC. */
  capPrecision?: string | null;
  capInterRow?: string | null;
  label: string;
  variety: { name: string | null; gnis: string | null } | null;
  sownOn: string | null;
  harvestedOn: string | null;
  /** Destination de la culture (pâturée et fauchée, grain…). */
  destination: string | null;
}

/**
 * Une culture d'une campagne sur une parcelle. Plusieurs cultures peuvent
 * partager la même terre la même campagne (culture principale, puis
 * interculture ou dérobée : « parcelle secondaire » de Geofolia) : elles
 * ont la même `landKey`, et deviennent des productions d'une même parcelle
 * Fourmy.
 */
export interface BundleParcel {
  /** Numéro de travail (« 143 »), ou « îlot/parcelle » PAC. */
  key: string;
  /** Clé de la terre : celle de la culture principale (= `key` pour elle). */
  landKey: string;
  /** Culture secondaire (interculture, dérobée) sur la terre d'une autre. */
  secondary: boolean;
  campaign: number;
  name: string;
  shape: MultiPolygon | null;
  areaM2: number | null;
  /** N° d'îlot PAC déclaré par le logiciel. */
  islet: string | null;
  inseeCode: string | null;
  crop: BundleCrop;
  soil: { code: string | null; label: string | null } | null;
  yield: { objective: number | null; realized: number | null; unit: string | null } | null;
  /** Conseils de fumure P, K, Mg… (kg/ha). */
  advice: Record<string, number> | null;
  /** Surface non épandable, surfaces épandables (m²). */
  spreadable: Record<string, number> | null;
  /** Identifiants de la source, par espace de noms (« geofolia.field »). */
  sourceIds: Record<string, string>;
}

export interface BundleHistoryCrop {
  parcelKey: string;
  /** Campagne passée. */
  campaign: number;
  aeeCode: string | null;
  /** Complément, période de semis, usage final (DAPLOS). */
  aeeComplement?: string | null;
  aeeSowingPeriod?: string | null;
  aeeUsage?: string | null;
  label: string;
}

export interface BundleCapRef {
  kind: "islet" | "parcel";
  /** N° d'îlot de référence, ou « îlot/parcelle ». */
  ref: string;
  campaign: number;
  isletNumber: string;
  parcelNumber: string | null;
  capCode: string | null;
  admissibleAreaM2: number | null;
  shape: MultiPolygon | null;
  attrs: Record<string, unknown>;
}

export interface BundleLandscapeFeature {
  source: "telepac.sna" | "telepac.zdh";
  /** numeroSna, numeroZdh. */
  ref: string;
  category: string | null;
  /** Code TelePAC (« V4 »…), « ZDH ». */
  capType: string;
  widthM: number | null;
  areaM2: number | null;
  geometry: Polygon | MultiPolygon | Point;
  attrs: Record<string, unknown>;
}

export const ARTICLE_NATURES = ["phyto", "adjuvant", "seed", "fertilizer", "amendment", "water", "harvest", "other"] as const;
export type ArticleNature = (typeof ARTICLE_NATURES)[number];

export const NUTRIENTS = ["n", "p2o5", "k2o", "mgo", "so3", "cao", "na2o", "b", "cu", "zn", "mn", "fe", "mo", "co", "ms", "cn"] as const;
export type Nutrient = (typeof NUTRIENTS)[number];

export interface BundleArticle {
  /** SupplyId Geofolia, sinon nom normalisé. */
  key: string;
  name: string;
  nature: ArticleNature;
  amm: string | null;
  gnis: string | null;
  /** Unité Fourmy (`kilogram`, `liter`, `ton`…). */
  unit: string;
  /** Teneurs (% du produit brut), quand le fichier les donne. */
  composition: Partial<Record<Nutrient, number>> | null;
  /** Espèce (semence, récolte). */
  species: string | null;
  /** Motif de traitement d'un phyto (herbicide…), s'il est connu. */
  purpose?: TreatmentPurpose;
  /** Fertilisant organique (effluent d'élevage, sous-produit). */
  organic?: boolean;
  sourceIds: Record<string, string>;
}

export interface BundlePerson {
  key: string;
  firstName: string | null;
  lastName: string;
  startedOn: string | null;
  sourceIds: Record<string, string>;
}

export interface BundleQuantity {
  articleKey: string;
  /** Quantité sur la parcelle, et dose par hectare, dans `unit`. */
  total: number | null;
  perHa: number | null;
  unit: string;
}

export interface BundleWorkUnit {
  /** RecognitionId Geofolia = intervention_guid DAPLOS, en majuscules sans tirets. */
  guid: string;
  /** ActionId Geofolia (regroupe plusieurs parcelles) ; null en DAPLOS. */
  groupKey: string | null;
  parcelKey: string;
  campaign: number;
  operation: { aeeCode: string | null; label: string; category: string | null };
  status: "done" | "planned";
  /** Date de début (AAAA-MM-JJ) et de fin si différente. */
  on: string;
  until: string | null;
  workedAreaM2: number | null;
  inputs: BundleQuantity[];
  outputs: BundleQuantity[];
  /** Eau d'irrigation apportée sur la parcelle (L). */
  waterL: number | null;
  weather: { temperatureC?: number; windKmh?: number; humidity?: number } | null;
  purpose: string | null;
  notes: string | null;
  doerKeys: string[];
  modifiedBy: string | null;
}

export interface BundleWarning {
  level: "info" | "warning" | "blocking";
  message: string;
  /** Clé source concernée (parcelle, article, GUID…). */
  ref?: string;
}

/** Bundle vide d'un format : point de départ des lecteurs. */
export function emptyBundle(format: ImportFormat): ImportBundle {
  return {
    format,
    producedBy: null,
    exportedAt: null,
    farm: { siret: null, pacage: null, name: null, email: null, address: null },
    campaigns: [],
    parcels: [],
    history: [],
    capRefs: [],
    landscape: [],
    articles: [],
    people: [],
    workUnits: [],
    vinePlantings: [],
    notImported: [],
    warnings: [],
    capDeclaration: null,
  };
}

/** GUID normalisé : majuscules, sans tirets ni accolades (`1e2fe394-ab31-…` → `1E2FE394AB31…`). */
export function normalizeGuid(guid: string): string {
  return guid.replace(/[{}-]/g, "").toUpperCase();
}
