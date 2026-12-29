import { useMemo, useState } from "react";
import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Group,
  Menu,
  Modal,
  NumberInput,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
  Timeline,
  Tooltip,
} from "@mantine/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal } from "lucide-react";
import type { VinePlanting, VinePlantingPatch } from "@fourmy/contracts";
import { vineCampaignOf } from "@fourmy/domain";
import { api, ApiError, farmPath } from "../../app/api";
import { formatDate } from "../../app/labels";
import { useParcelNames } from "../../app/queries";
import type { Columns } from "../../app/columns";
import { sortRows, type Sort } from "../../app/sort";
import { SortableTh } from "../../components/SortableTh";
import { RenamePlantingDialog } from "../parcels/RenameDialogs";
import { PLANTING_COLUMNS, plantingSortDefs } from "./plantingColumns";
import { dayEnd, dayStart, invalidateVine } from "./queries";

const fmt = (n: number, digits = 0) =>
  n.toLocaleString("fr-FR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
export const ha = (m2: number) => `${fmt(m2 / 10_000, 2)} ha`;

/** « 17999-000-0A-0001 » → « A 1 » (section et numéro, préfixe s'il y en a un). */
export function cadastralLabel(ref: string): string {
  const [, prefix, section, number] = ref.split("-");
  return `${prefix && prefix !== "000" ? `${prefix} ` : ""}${section!.replace(/^0/, "")} ${Number(number)}`;
}

/** Libellé court du produit du CVI (« Vin destiné à l'élaboration de Cognac Fins Bois » → « Cognac Fins Bois »). */
export const productShort = (label: string | null) =>
  (label ?? "—").replace(/^Vin destiné à l'élaboration (de |d')/i, "");

const errorText = (e: unknown) =>
  e instanceof ApiError ? (e.detail ?? e.title) : String(e);
const today = () => new Date().toISOString().slice(0, 10);

/** Entrée en production à la campagne : badge (R-PLT-4). */
function ProductionBadge({
  p,
  campaign,
}: {
  p: VinePlanting;
  campaign: number;
}) {
  if (p.status === "grubbed")
    return (
      <Badge size="sm" color="gray" variant="light">
        arrachée
      </Badge>
    );
  if (p.firstProductionCampaign === null) {
    return (
      <Tooltip label="Date de plantation inconnue au CVI : comptée en production.">
        <Badge size="sm" color="paille" variant="light">
          date inconnue
        </Badge>
      </Tooltip>
    );
  }
  return p.firstProductionCampaign > campaign ? (
    <Tooltip
      label={`Jeune vigne : première vendange en ${p.firstProductionCampaign}${p.productionRule === "override" ? " (saisie)" : ""}`}
    >
      <Badge size="sm" color="ardoise" variant="light">
        jeune → {p.firstProductionCampaign}
      </Badge>
    </Tooltip>
  ) : (
    <Badge size="sm" color="lichen" variant="light">
      en production
    </Badge>
  );
}

type Dialog = {
  kind: "edit" | "move" | "grub" | "history" | "rename";
  planting: VinePlanting;
} | null;

/**
 * Tableau des plantations (lot VI6, R-PLT-1) : cépage, porte-greffe, année,
 * âge, écartements, densité, surface, produit, référence cadastrale, entrée
 * en production. Le responsable corrige (nouvelle version datée), déplace,
 * arrache ; chacun lit l'historique.
 */
export function PlantingsTable({
  farmId,
  plantings,
  day,
  editable,
  columns,
  sort,
  showParcel = false,
}: {
  farmId: string;
  plantings: VinePlanting[];
  day: string;
  editable: boolean;
  /** Colonnes affichées (#255), choisies par l'appelant. */
  columns: Columns;
  /** Tri par colonne (#255), gardé dans l'adresse. */
  sort: Sort;
  showParcel?: boolean;
}) {
  const names = useParcelNames(farmId);
  const [dialog, setDialog] = useState<Dialog>(null);
  const campaign = vineCampaignOf(dayEnd(day));
  const close = () => setDialog(null);
  const show = (key: string) =>
    (key !== "parcelle" || showParcel) && columns.visible(key);
  const rows = useMemo(
    () =>
      sortRows(
        plantings,
        plantingSortDefs({
          campaign,
          parcelName: (id) => names.data?.get(id) ?? null,
        }),
        sort.state,
      ),
    [plantings, campaign, names.data, sort.state],
  );
  return (
    <>
      <Table.ScrollContainer minWidth={900}>
        <Table fz="sm" highlightOnHover aria-label="Plantations">
          <Table.Thead>
            <Table.Tr>
              {PLANTING_COLUMNS.filter((h) => show(h.key)).map((h) => (
                <SortableTh
                  key={h.key}
                  sortKey={h.key}
                  sort={sort}
                  ta={RIGHT.has(h.key) ? "right" : undefined}
                >
                  {h.label}
                </SortableTh>
              ))}
              <Table.Th aria-label="Actions" />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((p) => {
              const year = p.plantedOn ? Number(p.plantedOn.slice(0, 4)) : null;
              return (
                <Table.Tr key={p.id}>
                  {show("cadastre") && (
                    <Table.Td>
                      {cadastralLabel(p.cadastralRef)}
                      <Text span size="xs" c="dimmed">
                        {" "}
                        n° {Number(p.orderNo)}
                      </Text>
                    </Table.Td>
                  )}
                  {show("parcelle") && (
                    <Table.Td>
                      {p.landParcelId ? (
                        (names.data?.get(p.landParcelId) ?? "…")
                      ) : (
                        <Text span c="dimmed" size="sm">
                          sans parcelle
                        </Text>
                      )}
                    </Table.Td>
                  )}
                  {show("cepage") && (
                    <Table.Td>
                      {p.varietyLabel}
                      {p.name && (
                        <Text size="xs" c="dimmed">
                          {p.name}
                        </Text>
                      )}
                    </Table.Td>
                  )}
                  {show("portegreffe") && (
                    <Table.Td>{p.rootstockLabel ?? "—"}</Table.Td>
                  )}
                  {show("annee") && (
                    <Table.Td ta="right" className="lv-num">
                      {year ?? "?"}
                    </Table.Td>
                  )}
                  {show("age") && (
                    <Table.Td ta="right" className="lv-num">
                      {year !== null ? `${campaign - year} ans` : "—"}
                    </Table.Td>
                  )}
                  {show("ecartements") && (
                    <Table.Td ta="right" className="lv-num">
                      {p.rowSpacingCm && p.plantSpacingCm
                        ? `${p.rowSpacingCm} × ${p.plantSpacingCm} cm`
                        : "—"}
                    </Table.Td>
                  )}
                  {show("densite") && (
                    <Table.Td ta="right" className="lv-num">
                      {p.densityPerHa ? `${fmt(p.densityPerHa)} p/ha` : "—"}
                    </Table.Td>
                  )}
                  {show("surface") && (
                    <Table.Td ta="right" className="lv-num">
                      {ha(p.areaM2)}
                    </Table.Td>
                  )}
                  {show("produit") && (
                    <Table.Td maw={220}>
                      <Text
                        size="sm"
                        lineClamp={1}
                        title={p.productLabel ?? undefined}
                      >
                        {productShort(p.productLabel)}
                      </Text>
                    </Table.Td>
                  )}
                  {show("production") && (
                    <Table.Td>
                      <ProductionBadge p={p} campaign={campaign} />
                    </Table.Td>
                  )}
                  <Table.Td>
                    <Menu position="bottom-end" withinPortal>
                      <Menu.Target>
                        <ActionIcon
                          variant="subtle"
                          color="gray"
                          aria-label={`Actions sur ${cadastralLabel(p.cadastralRef)} n° ${Number(p.orderNo)}`}
                        >
                          <MoreHorizontal size={16} />
                        </ActionIcon>
                      </Menu.Target>
                      <Menu.Dropdown>
                        <Menu.Item
                          onClick={() =>
                            setDialog({ kind: "history", planting: p })
                          }
                        >
                          Historique
                        </Menu.Item>
                        {editable && (
                          <>
                            <Menu.Item
                              onClick={() =>
                                setDialog({ kind: "edit", planting: p })
                              }
                            >
                              Corriger ou surgreffer
                            </Menu.Item>
                            <Menu.Item
                              onClick={() =>
                                setDialog({ kind: "move", planting: p })
                              }
                            >
                              Changer de parcelle
                            </Menu.Item>
                            {p.name && (
                              <Menu.Item
                                onClick={() =>
                                  setDialog({ kind: "rename", planting: p })
                                }
                              >
                                Renommer
                              </Menu.Item>
                            )}
                            {p.status === "planted" && (
                              <Menu.Item
                                color="brique"
                                onClick={() =>
                                  setDialog({ kind: "grub", planting: p })
                                }
                              >
                                Arracher
                              </Menu.Item>
                            )}
                          </>
                        )}
                      </Menu.Dropdown>
                    </Menu>
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      {dialog?.kind === "history" && (
        <HistoryModal
          farmId={farmId}
          planting={dialog.planting}
          onClose={close}
        />
      )}
      {dialog?.kind === "rename" && (
        <RenamePlantingDialog
          plantingId={dialog.planting.id}
          name={dialog.planting.name ?? ""}
          mode={dialog.planting.nameMode}
          opened
          onClose={close}
        />
      )}
      {dialog?.kind === "edit" && (
        <EditModal farmId={farmId} planting={dialog.planting} onClose={close} />
      )}
      {dialog?.kind === "move" && (
        <MoveModal
          farmId={farmId}
          planting={dialog.planting}
          names={names.data}
          onClose={close}
        />
      )}
      {dialog?.kind === "grub" && (
        <GrubModal farmId={farmId} planting={dialog.planting} onClose={close} />
      )}
    </>
  );
}

/** Colonnes alignées à droite (nombres). */
const RIGHT = new Set(["annee", "age", "ecartements", "densite", "surface"]);

const title = (p: VinePlanting) =>
  `${cadastralLabel(p.cadastralRef)} n° ${Number(p.orderNo)} · ${p.varietyLabel}`;

/** Écriture datée d'une plantation (PATCH ou déplacement). */
function useWrite(farmId: string, planting: VinePlanting, onDone: () => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (
      w:
        | { patch: VinePlantingPatch }
        | { move: { landParcelId: string | null; at: string } },
    ) =>
      "patch" in w
        ? api.patch<VinePlanting>(
            farmPath(farmId, `/vine/plantings/${planting.id}`),
            w.patch,
          )
        : api.post<VinePlanting>(
            farmPath(farmId, `/vine/plantings/${planting.id}/move`),
            w.move,
          ),
    onSuccess: () => {
      invalidateVine(client);
      onDone();
    },
  });
}

function EffectiveDate({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <TextInput
      type="date"
      label="Date d'effet"
      description="L'état d'avant reste dans l'historique."
      value={value}
      onChange={(e) => onChange(e.currentTarget.value)}
      required
    />
  );
}

function EditModal({
  farmId,
  planting: p,
  onClose,
}: {
  farmId: string;
  planting: VinePlanting;
  onClose: () => void;
}) {
  const [at, setAt] = useState(today());
  const [f, setF] = useState({
    varietyLabel: p.varietyLabel,
    rootstockLabel: p.rootstockLabel ?? "",
    areaHa: p.areaM2 / 10_000,
    plantedOn: p.plantedOn ?? "",
    rowSpacingCm: p.rowSpacingCm ?? "",
    plantSpacingCm: p.plantSpacingCm ?? "",
    productionStartOverride: p.productionStartOverride ?? "",
    motive: p.motive ?? "",
  });
  const write = useWrite(farmId, p, onClose);
  const num = (v: string | number) => (v === "" ? null : Number(v));
  const submit = () => {
    const next: VinePlantingPatch = {
      varietyLabel: f.varietyLabel.trim(),
      rootstockLabel: f.rootstockLabel.trim() || null,
      areaM2: Math.round(Number(f.areaHa) * 10_000),
      plantedOn: f.plantedOn || null,
      rowSpacingCm: num(f.rowSpacingCm),
      plantSpacingCm: num(f.plantSpacingCm),
      productionStartOverride: num(f.productionStartOverride),
      motive: f.motive.trim() || null,
    };
    // Seuls les champs changés partent : la version suivante reprend les autres.
    const changed = Object.fromEntries(
      Object.entries(next).filter(
        ([k, v]) =>
          JSON.stringify(v) !== JSON.stringify(p[k as keyof VinePlanting]),
      ),
    );
    if (next.varietyLabel !== p.varietyLabel) changed.varietyCode = null;
    write.mutate({ patch: { ...changed, at: dayStart(at) } });
  };
  return (
    <Modal opened onClose={onClose} title={`Corriger ${title(p)}`} size="lg">
      <Stack>
        <Group grow>
          <TextInput
            label="Cépage"
            value={f.varietyLabel}
            onChange={(e) =>
              setF({ ...f, varietyLabel: e.currentTarget.value })
            }
            description="Un surgreffage change le cépage à la date d'effet."
            required
          />
          <TextInput
            label="Porte-greffe"
            value={f.rootstockLabel}
            onChange={(e) =>
              setF({ ...f, rootstockLabel: e.currentTarget.value })
            }
          />
        </Group>
        <Group grow>
          <NumberInput
            label="Surface (ha)"
            value={f.areaHa}
            onChange={(v) => setF({ ...f, areaHa: Number(v) })}
            min={0.0001}
            decimalScale={4}
            decimalSeparator=","
          />
          <TextInput
            type="date"
            label="Date de plantation"
            value={f.plantedOn}
            onChange={(e) => setF({ ...f, plantedOn: e.currentTarget.value })}
          />
        </Group>
        <Group grow>
          <NumberInput
            label="Inter-rang (cm)"
            value={f.rowSpacingCm}
            onChange={(v) =>
              setF({ ...f, rowSpacingCm: v === "" ? "" : Number(v) })
            }
            min={1}
            max={999}
          />
          <NumberInput
            label="Entre pieds (cm)"
            value={f.plantSpacingCm}
            onChange={(v) =>
              setF({ ...f, plantSpacingCm: v === "" ? "" : Number(v) })
            }
            min={1}
            max={999}
          />
        </Group>
        <Group grow>
          <NumberInput
            label="Première vendange (saisie)"
            description={`Calculée : ${p.productionRule === "override" ? "—" : (p.firstProductionCampaign ?? "date inconnue")}. Laisser vide pour la règle.`}
            value={f.productionStartOverride}
            onChange={(v) =>
              setF({ ...f, productionStartOverride: v === "" ? "" : Number(v) })
            }
            min={1900}
            max={2200}
          />
          <TextInput
            label="Motif"
            value={f.motive}
            onChange={(e) => setF({ ...f, motive: e.currentTarget.value })}
            placeholder="Surgreffage, complantation…"
          />
        </Group>
        <EffectiveDate value={at} onChange={setAt} />
        {write.error && <Alert color="brique">{errorText(write.error)}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Annuler
          </Button>
          <Button
            onClick={submit}
            loading={write.isPending}
            disabled={!f.varietyLabel.trim() || !(Number(f.areaHa) > 0) || !at}
          >
            Enregistrer
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function MoveModal({
  farmId,
  planting: p,
  names,
  onClose,
}: {
  farmId: string;
  planting: VinePlanting;
  names?: Map<string, string>;
  onClose: () => void;
}) {
  const [at, setAt] = useState(today());
  const [target, setTarget] = useState<string>(p.landParcelId ?? "none");
  const write = useWrite(farmId, p, onClose);
  const data = [
    { value: "none", label: "Sans parcelle" },
    ...[...(names ?? new Map())]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  ];
  return (
    <Modal opened onClose={onClose} title={`Changer de parcelle : ${title(p)}`}>
      <Stack>
        <Select
          label="Parcelle de la ferme"
          data={data}
          value={target}
          onChange={(v) => setTarget(v ?? "none")}
          searchable
          allowDeselect={false}
        />
        <EffectiveDate value={at} onChange={setAt} />
        {write.error && <Alert color="brique">{errorText(write.error)}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Annuler
          </Button>
          <Button
            onClick={() =>
              write.mutate({
                move: {
                  landParcelId: target === "none" ? null : target,
                  at: dayStart(at),
                },
              })
            }
            loading={write.isPending}
            disabled={target === (p.landParcelId ?? "none") || !at}
          >
            Déplacer
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function GrubModal({
  farmId,
  planting: p,
  onClose,
}: {
  farmId: string;
  planting: VinePlanting;
  onClose: () => void;
}) {
  const [at, setAt] = useState(today());
  const [partial, setPartial] = useState<number | "">("");
  const write = useWrite(farmId, p, onClose);
  const remaining =
    partial === "" ? null : Math.round(Number(partial) * 10_000);
  return (
    <Modal opened onClose={onClose} title={`Arracher ${title(p)}`}>
      <Stack>
        <NumberInput
          label="Surface restante (ha)"
          description={`Arrachage partiel seulement ; vide : toute la plantation (${ha(p.areaM2)}).`}
          value={partial}
          onChange={(v) => setPartial(v === "" ? "" : Number(v))}
          min={0.0001}
          max={p.areaM2 / 10_000}
          decimalScale={4}
          decimalSeparator=","
        />
        <EffectiveDate value={at} onChange={setAt} />
        {write.error && <Alert color="brique">{errorText(write.error)}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Annuler
          </Button>
          <Button
            color="brique"
            onClick={() =>
              write.mutate({
                patch: remaining
                  ? {
                      areaM2: remaining,
                      motive: "Arrachage partiel",
                      at: dayStart(at),
                    }
                  : { status: "grubbed", at: dayStart(at) },
              })
            }
            loading={write.isPending}
            disabled={
              !at ||
              (remaining !== null && !(remaining > 0 && remaining < p.areaM2))
            }
          >
            Arracher
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function HistoryModal({
  farmId,
  planting: p,
  onClose,
}: {
  farmId: string;
  planting: VinePlanting;
  onClose: () => void;
}) {
  const history = useQuery({
    queryKey: ["vine-history", farmId, p.id],
    queryFn: () =>
      api.get<{ items: VinePlanting[] }>(
        farmPath(farmId, `/vine/plantings/${p.id}/history`),
      ),
  });
  const items = history.data?.items ?? [];
  return (
    <Modal
      opened
      onClose={onClose}
      title={`Historique : ${title(p)}`}
      size="lg"
    >
      {history.error && (
        <Alert color="brique">{errorText(history.error)}</Alert>
      )}
      <Timeline
        active={items.length - 1}
        bulletSize={14}
        lineWidth={2}
        aria-label="Versions de la plantation"
      >
        {items.map((v, i) => {
          const before = items[i + 1];
          const changes = before
            ? (
                [
                  "varietyLabel",
                  "rootstockLabel",
                  "areaM2",
                  "plantedOn",
                  "status",
                  "landParcelId",
                  "productionStartOverride",
                ] as const
              ).filter((k) => v[k] !== before[k])
            : [];
          return (
            <Timeline.Item
              key={v.versionId}
              title={`Depuis le ${formatDate(v.validFrom)}${v.validTo ? ` jusqu'au ${formatDate(v.validTo)}` : ""}`}
            >
              <Text size="sm">
                {v.varietyLabel} · {ha(v.areaM2)} ·{" "}
                {v.status === "grubbed" ? "arrachée" : "plantée"}
                {v.motive ? ` · ${v.motive}` : ""}
              </Text>
              {changes.length > 0 && (
                <Text size="xs" c="dimmed">
                  Changé : {changes.map((k) => CHANGE_LABELS[k]).join(", ")}
                </Text>
              )}
              {!before && (
                <Text size="xs" c="dimmed">
                  {v.source === "cvi" ? "Importée du CVI" : "Saisie"}
                </Text>
              )}
            </Timeline.Item>
          );
        })}
      </Timeline>
    </Modal>
  );
}

const CHANGE_LABELS: Record<string, string> = {
  varietyLabel: "cépage",
  rootstockLabel: "porte-greffe",
  areaM2: "surface",
  plantedOn: "date de plantation",
  status: "statut",
  landParcelId: "parcelle",
  productionStartOverride: "première vendange",
};
