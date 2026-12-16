import { useEffect, useMemo, useState } from "react";
import { Badge, Button, Checkbox, Group, NumberInput, Paper, Select, Stack, Text, Textarea, TextInput, Title } from "@mantine/core";
import type { Polygon } from "geojson";
import type { CapDeclaration, CapIslet, CapIsletWrite, CapLandscapeItem, CapParcel } from "@fourmy/contracts";
import { CAP_BORDER_CODES, CAP_CROPS_2026, capCrop } from "@fourmy/certification-refs";
import type { CapPick } from "./CapMap";
import type { CapWrite } from "./queries";

const ha = (m2: number) => `${(m2 / 10_000).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ha`;
const CROP_OPTIONS = CAP_CROPS_2026.map((c) => ({ value: c.code, label: `${c.code} — ${c.label}` }));
const BORDERS = new Set<string>(CAP_BORDER_CODES);

function find(d: CapDeclaration, pick: CapPick): { islet?: CapIslet; parcel?: CapParcel; item?: CapLandscapeItem } {
  if (pick.kind === "islets") return { islet: d.islets.find((i) => i.id === pick.id) };
  if (pick.kind === "parcels") {
    for (const i of d.islets) {
      const parcel = i.parcels.find((p) => p.id === pick.id);
      if (parcel) return { islet: i, parcel };
    }
    return {};
  }
  return { item: d.landscape.find((l) => l.id === pick.id) };
}

/**
 * Fiche latérale d'un objet de la déclaration (lot PA6a) : attributs de la
 * parcelle PAC, contour de l'îlot (motif exigé), élément du paysage. En
 * lecture seule pour la déclaration déposée ou sans droit d'écriture.
 */
export function CapSheet({
  declaration,
  pick,
  canEdit,
  busy,
  editing,
  shape,
  onEdit,
  onWrite,
  onClose,
}: {
  declaration: CapDeclaration;
  pick: CapPick;
  canEdit: boolean;
  busy: boolean;
  /** Contour en cours de modification sur la carte. */
  editing: boolean;
  /** Nouveau contour tracé, pas encore enregistré. */
  shape: Polygon | null;
  onEdit: (on: boolean) => void;
  onWrite: (w: CapWrite) => void;
  onClose: () => void;
}) {
  const { islet, parcel, item } = find(declaration, pick);
  if (!islet && !item) {
    return (
      <Paper withBorder p="sm">
        <Text size="sm">Objet introuvable (supprimé ?).</Text>
        <Button mt="xs" size="compact-sm" variant="subtle" onClick={onClose}>
          Fermer
        </Button>
      </Paper>
    );
  }
  return (
    <Paper withBorder p="sm" aria-label="Fiche de l'objet PAC">
      {parcel && islet ? (
        <ParcelForm key={parcel.id} islet={islet} parcel={parcel} canEdit={canEdit} busy={busy} onWrite={onWrite} />
      ) : islet ? (
        <IsletForm key={islet.id} islet={islet} canEdit={canEdit} busy={busy} editing={editing} shape={shape} onEdit={onEdit} onWrite={onWrite} />
      ) : (
        <LandscapeForm key={item!.id} item={item!} canEdit={canEdit} busy={busy} onWrite={onWrite} />
      )}
      <Group justify="space-between" mt="sm">
        {canEdit ? (
          <Button
            size="compact-sm"
            color="brique"
            variant="subtle"
            disabled={busy}
            onClick={() => onWrite({ kind: "delete", objects: pick.kind, id: pick.id })}
          >
            {pick.kind === "islets" ? "Supprimer l'îlot et ses parcelles" : "Supprimer"}
          </Button>
        ) : (
          <span />
        )}
        <Button size="compact-sm" variant="subtle" onClick={onClose}>
          Fermer
        </Button>
      </Group>
    </Paper>
  );
}

function ParcelForm({ islet, parcel, canEdit, busy, onWrite }: { islet: CapIslet; parcel: CapParcel; canEdit: boolean; busy: boolean; onWrite: (w: CapWrite) => void }) {
  const [cropCode, setCropCode] = useState(parcel.cropCode);
  const [precision, setPrecision] = useState(parcel.precision);
  const [secondaryCode, setSecondaryCode] = useState(parcel.secondaryCode ?? "");
  const [iae, setIae] = useState(parcel.iae);
  const [noPhyto, setNoPhyto] = useState(parcel.noPhyto);
  const [attached, setAttached] = useState<number | null>(parcel.attachedNumber);
  const crop = cropCode ? capCrop(cropCode) : undefined;
  const precisions = useMemo(() => (crop?.precisions ?? []).map((p) => ({ value: p.code, label: `${p.code} — ${p.label}` })), [crop]);
  // Code changé : précision par défaut s'il n'y en a qu'une, sinon à choisir.
  useEffect(() => {
    if (!crop) return;
    if (crop.precisionKind !== "list") setPrecision(null);
    else if (!crop.precisions.some((p) => p.code === precision)) setPrecision(crop.precisions.length === 1 ? crop.precisions[0]!.code : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seulement au changement de code
  }, [cropCode]);
  const border = !!cropCode && BORDERS.has(cropCode);
  const changed =
    cropCode !== parcel.cropCode ||
    precision !== parcel.precision ||
    (secondaryCode || null) !== parcel.secondaryCode ||
    iae !== parcel.iae ||
    noPhyto !== parcel.noPhyto ||
    attached !== parcel.attachedNumber;
  return (
    <Stack gap="xs">
      <Group justify="space-between">
        <Title order={5}>
          Parcelle {islet.number}.{parcel.number}
        </Title>
        <Badge variant="light">{ha(parcel.declaredAreaM2 ?? parcel.areaM2)}</Badge>
      </Group>
      {parcel.toCheck.map((t) => (
        <Text key={t.code} size="xs" c="paille.8">
          À vérifier : {t.message}
        </Text>
      ))}
      <Select label="Culture" searchable data={CROP_OPTIONS} value={cropCode} onChange={setCropCode} disabled={!canEdit} clearable />
      {crop?.precisionKind === "list" && (
        <Select label="Précision" data={precisions} value={precision} onChange={setPrecision} disabled={!canEdit} />
      )}
      {(crop?.precisionKind === "hemp-variety" || crop?.precisionKind === "tcr-species") && (
        <TextInput label="Précision" value={precision ?? ""} onChange={(e) => setPrecision(e.currentTarget.value || null)} disabled={!canEdit} maxLength={3} />
      )}
      {border && (
        <NumberInput label="Parcelle de rattachement" min={1} value={attached ?? ""} onChange={(v) => setAttached(typeof v === "number" ? v : null)} disabled={!canEdit} />
      )}
      <TextInput
        label="Culture secondaire"
        description="Code du couvert ou A00 (terres arables)"
        value={secondaryCode}
        onChange={(e) => setSecondaryCode(e.currentTarget.value.toUpperCase())}
        maxLength={3}
        disabled={!canEdit}
      />
      {cropCode === "JAC" && (
        <>
          <Checkbox label="Jachère comptée en IAE" checked={iae} onChange={(e) => setIae(e.currentTarget.checked)} disabled={!canEdit} />
          {iae && <Checkbox label="Engagement de non-utilisation de produits phytosanitaires" checked={noPhyto} onChange={(e) => setNoPhyto(e.currentTarget.checked)} disabled={!canEdit} />}
        </>
      )}
      {parcel.grassAge !== null && (
        <Text size="xs" c="dimmed">
          En herbe depuis {parcel.grassAge} an(s).
        </Text>
      )}
      {canEdit && (
        <Button
          size="compact-sm"
          disabled={!changed || busy}
          onClick={() =>
            onWrite({
              kind: "parcels",
              id: parcel.id,
              body: {
                cropCode,
                precision,
                secondaryCode: secondaryCode || null,
                iae: cropCode === "JAC" && iae,
                noPhyto: cropCode === "JAC" && iae && noPhyto,
                attachedNumber: border ? attached : null,
              },
            })
          }
        >
          Enregistrer
        </Button>
      )}
    </Stack>
  );
}

function IsletForm({
  islet,
  canEdit,
  busy,
  editing,
  shape,
  onEdit,
  onWrite,
}: {
  islet: CapIslet;
  canEdit: boolean;
  busy: boolean;
  editing: boolean;
  shape: Polygon | null;
  onEdit: (on: boolean) => void;
  onWrite: (w: CapWrite) => void;
}) {
  const [reason, setReason] = useState("");
  const filiation = { reference: "îlot de référence", modified: "contour modifié", new: "nouvel îlot" }[islet.filiation];
  return (
    <Stack gap="xs">
      <Group justify="space-between">
        <Title order={5}>Îlot {islet.number}</Title>
        <Badge variant="light">{ha(islet.areaM2)}</Badge>
      </Group>
      <Text size="sm">
        {filiation}
        {islet.reference ? ` · ${islet.reference}` : ""}
        {islet.communeInsee ? ` · commune ${islet.communeInsee}` : ""}
      </Text>
      {islet.changeReason && (
        <Text size="xs" c="dimmed">
          Motif : {islet.changeReason}
        </Text>
      )}
      <Text size="xs" c="dimmed">
        {islet.parcels.length} parcelle(s)
      </Text>
      {canEdit && !editing && (
        <Button size="compact-sm" variant="light" onClick={() => onEdit(true)}>
          Modifier le contour
        </Button>
      )}
      {editing && (
        <>
          <Text size="xs">Déplacez les sommets sur la carte, puis donnez le motif du changement (exigé par telepac).</Text>
          <Textarea label="Motif du changement de contour" required value={reason} onChange={(e) => setReason(e.currentTarget.value)} autosize minRows={2} />
          <Group gap="xs">
            <Button
              size="compact-sm"
              disabled={!shape || reason.trim().length < 3 || busy}
              onClick={() => onWrite({ kind: "islets", id: islet.id, body: { geometry: shape as unknown as NonNullable<CapIsletWrite["geometry"]>, changeReason: reason.trim() } })}
            >
              Enregistrer le contour
            </Button>
            <Button size="compact-sm" variant="subtle" onClick={() => onEdit(false)}>
              Annuler
            </Button>
          </Group>
        </>
      )}
    </Stack>
  );
}

function LandscapeForm({ item, canEdit, busy, onWrite }: { item: CapLandscapeItem; canEdit: boolean; busy: boolean; onWrite: (w: CapWrite) => void }) {
  const [type, setType] = useState(item.type ?? "");
  const [width, setWidth] = useState<number | null>(item.widthM);
  const changed = (type || null) !== item.type || width !== item.widthM;
  return (
    <Stack gap="xs">
      <Title order={5}>{item.kind === "zdh" ? "Zone de densité homogène" : "Surface non agricole"}</Title>
      <Text size="sm">
        {item.ref ?? item.creationRef ?? "sans référence"}
        {item.category ? ` · ${item.category}` : ""}
        {item.density ? ` · densité ${item.density}` : ""}
      </Text>
      {item.kind === "sna" && (
        <>
          <TextInput label="Type" value={type} onChange={(e) => setType(e.currentTarget.value.toUpperCase())} maxLength={2} disabled={!canEdit} />
          {type === "V4" && (
            <NumberInput label="Largeur de la haie (m)" min={0.1} max={1000} decimalScale={1} value={width ?? ""} onChange={(v) => setWidth(typeof v === "number" ? v : null)} disabled={!canEdit} />
          )}
          {canEdit && (
            <Button size="compact-sm" disabled={!changed || busy} onClick={() => onWrite({ kind: "landscape", id: item.id, body: { type: type || null, widthM: width } })}>
              Enregistrer
            </Button>
          )}
        </>
      )}
    </Stack>
  );
}
