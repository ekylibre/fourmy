import { List, Text } from "@mantine/core";
import type { CapFilingDiff } from "@fourmy/contracts";

const ha = (m2: number) => `${(m2 / 10_000).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ha`;
const refs = (list: (string | number)[]) => list.join(", ");

/**
 * Écart entre le brouillon et la déclaration déposée (lot PA7) : aperçu du
 * réimport d'un dossier telepac et brouillon archivé.
 */
export function CapFilingDiffList({ diff }: { diff: CapFilingDiff }) {
  if (diff.empty) {
    return (
      <Text size="sm" c="lichen.8">
        Aucun écart : la déclaration déposée reprend le brouillon (îlots, parcelles, cultures, surfaces à 1 % près).
      </Text>
    );
  }
  const { islets, parcels } = diff;
  return (
    <List size="sm" spacing={2} aria-label="Écart avec le brouillon">
      {islets.added.length > 0 && <List.Item>Îlots ajoutés dans telepac : {refs(islets.added)}</List.Item>}
      {islets.removed.length > 0 && <List.Item>Îlots du brouillon absents du dépôt : {refs(islets.removed)}</List.Item>}
      {parcels.added.length > 0 && <List.Item>Parcelles ajoutées dans telepac : {refs(parcels.added)}</List.Item>}
      {parcels.removed.length > 0 && <List.Item>Parcelles du brouillon absentes du dépôt : {refs(parcels.removed)}</List.Item>}
      {parcels.cropChanged.map((c) => (
        <List.Item key={`crop-${c.ref}`}>
          Parcelle {c.ref} : culture {c.from} dans le brouillon, {c.to} déposée
        </List.Item>
      ))}
      {parcels.areaChanged.map((a) => (
        <List.Item key={`area-${a.ref}`}>
          Parcelle {a.ref} : {ha(a.fromM2)} dans le brouillon, {ha(a.toM2)} déposée ({a.gapPct.toLocaleString("fr-FR")} %)
        </List.Item>
      ))}
    </List>
  );
}
