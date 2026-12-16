import { useState } from "react";
import { Alert, Button, Group, Modal, NumberInput, Select, SimpleGrid, Stack, Text, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  CASK_STATE_LABELS,
  CASK_TOAST_LABELS,
  CONTAINER_KIND_LABELS,
  CONTAINER_MATERIAL_LABELS,
  type CaskAttrs,
  type ContainerAt,
  type ContainerMaterial,
} from "@fourmy/contracts";
import { errorMessage } from "../../components/RouteError";
import { useContainerBatch, useCreateContainer, useMoveContainer, useRetireContainer, useUpdateContainer } from "./queries";
import { PlaceSelect } from "../places/PlaceSelect";

/**
 * Chai (lot VI8, R-CHAI-1) : création, modification et réforme d'un
 * contenant, création de fûts en série.
 */
type Place = { id: string; name: string };
type Kind = "tank" | "vat" | "cask" | "silo";

const KINDS = (["tank", "vat", "cask", "silo"] as const).map((k) => ({ value: k, label: CONTAINER_KIND_LABELS[k] }));
const MATERIALS = Object.entries(CONTAINER_MATERIAL_LABELS).map(([value, label]) => ({ value, label }));
const TOASTS = Object.entries(CASK_TOAST_LABELS).map(([value, label]) => ({ value, label }));
const STATES = Object.entries(CASK_STATE_LABELS).map(([value, label]) => ({ value, label }));
const wooden = (k: string) => k === "cask" || k === "vat" || k === "barrel";
const today = () => new Date().toISOString().slice(0, 10);

/** Bois d'un fût ou d'un foudre : origine, chauffe, année, état. */
function CaskFields({ value, onChange }: { value: CaskAttrs; onChange: (v: CaskAttrs) => void }) {
  const set = <K extends keyof CaskAttrs>(k: K, v: CaskAttrs[K] | null) => {
    const next = { ...value };
    if (v === null || v === "" || v === undefined) delete next[k];
    else next[k] = v;
    onChange(next);
  };
  return (
    <SimpleGrid cols={2}>
      <TextInput label="Origine du bois" value={value.woodOrigin ?? ""} onChange={(e) => set("woodOrigin", e.currentTarget.value)} />
      <Select label="Chauffe" data={TOASTS} value={value.toast ?? null} onChange={(v) => set("toast", v as CaskAttrs["toast"])} clearable />
      <NumberInput label="Année" value={value.year ?? ""} onChange={(v) => set("year", v === "" ? null : Number(v))} min={1900} max={2100} allowDecimal={false} />
      <Select label="État" data={STATES} value={value.state ?? null} onChange={(v) => set("state", v as CaskAttrs["state"])} clearable />
    </SimpleGrid>
  );
}

/** Création ou modification d'un contenant. */
export function ContainerModal({
  farmId,
  places,
  container,
  onClose,
  onMove,
}: {
  farmId: string;
  places: Place[];
  container?: ContainerAt;
  onClose: () => void;
  /** Ouvre le déplacement daté : le bâtiment ne se change pas ici. */
  onMove?: () => void;
}) {
  const create = useCreateContainer(farmId);
  const update = useUpdateContainer(farmId, container?.id ?? "");
  const [f, setF] = useState({
    name: container?.name ?? "",
    code: container?.code ?? "",
    placeId: container?.placeId ?? places[0]?.id ?? "",
    kind: (container?.version.kind ?? "tank") as Kind | "barrel",
    capacityL: (container?.version.capacityL ?? "") as number | "",
    material: (container?.version.material ?? null) as ContainerMaterial | null,
    attrs: (container?.version.attrs ?? {}) as CaskAttrs,
    since: today(),
  });
  const m = container ? update : create;
  const submit = () => {
    const attrs = wooden(f.kind) && Object.keys(f.attrs).length ? f.attrs : null;
    const done = () => {
      notifications.show({ color: "lichen", message: container ? "Contenant modifié." : "Contenant créé." });
      onClose();
    };
    if (container) update.mutate({ name: f.name, code: f.code || null, material: f.material, attrs }, { onSuccess: done });
    else create.mutate({ name: f.name, code: f.code || null, placeId: f.placeId, kind: f.kind as Kind, capacityL: Number(f.capacityL), material: f.material, attrs, since: f.since }, { onSuccess: done });
  };
  return (
    <Modal opened onClose={onClose} title={container ? `Modifier ${container.name}` : "Nouveau contenant"}>
      <Stack component="form" aria-label="Contenant" onSubmit={(e) => (e.preventDefault(), submit())}>
        <SimpleGrid cols={2}>
          <TextInput label="Nom" value={f.name} onChange={(e) => setF({ ...f, name: e.currentTarget.value })} required />
          <TextInput label="Numéro peint (facultatif)" value={f.code} onChange={(e) => setF({ ...f, code: e.currentTarget.value })} />
        </SimpleGrid>
        {container ? (
          <Group align="flex-end" gap="xs">
            <TextInput label="Bâtiment" value={places.find((p) => p.id === container.placeId)?.name ?? ""} readOnly style={{ flex: 1 }} />
            {onMove && (
              <Button variant="default" onClick={onMove}>
                Déplacer…
              </Button>
            )}
          </Group>
        ) : (
          <PlaceSelect places={places} value={f.placeId} onChange={(placeId) => setF({ ...f, placeId })} canCreate />
        )}
        {container ? (
          <Text size="sm" c="dimmed">
            {CONTAINER_KIND_LABELS[container.version.kind]} de {container.version.capacityL.toLocaleString("fr-FR")} l : une erreur de capacité ou de nature se corrige à part, avec son motif.
          </Text>
        ) : (
          <SimpleGrid cols={2}>
            <Select label="Nature" data={KINDS} value={f.kind} onChange={(v) => v && setF({ ...f, kind: v as Kind })} allowDeselect={false} />
            <NumberInput label="Capacité (l)" value={f.capacityL} onChange={(v) => setF({ ...f, capacityL: v === "" ? "" : Number(v) })} min={1} thousandSeparator=" " required />
          </SimpleGrid>
        )}
        <Select label="Matériau" data={MATERIALS} value={f.material} onChange={(v) => setF({ ...f, material: v as ContainerMaterial | null })} clearable />
        {wooden(f.kind) && <CaskFields value={f.attrs} onChange={(attrs) => setF({ ...f, attrs })} />}
        {!container && <TextInput type="date" label="Mise en service" value={f.since} onChange={(e) => setF({ ...f, since: e.currentTarget.value })} />}
        {m.error && <Alert color="brique">{errorMessage(m.error)}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" loading={m.isPending} disabled={!f.name.trim() || !f.placeId || (!container && !f.capacityL)}>
            Enregistrer
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/** Fûts en série : préfixe et numéros, mêmes capacité et bois. */
export function BatchModal({ farmId, places, onClose }: { farmId: string; places: Place[]; onClose: () => void }) {
  const batch = useContainerBatch(farmId);
  const [f, setF] = useState({ prefix: "F", from: 1 as number | "", to: 20 as number | "", digits: 3, placeId: places[0]?.id ?? "", kind: "cask" as Kind, capacityL: 350 as number | "", material: "oak" as ContainerMaterial | null, attrs: {} as CaskAttrs, since: today() });
  const count = typeof f.from === "number" && typeof f.to === "number" && f.to >= f.from ? f.to - f.from + 1 : 0;
  const name = (n: number) => `${f.prefix}${String(n).padStart(f.digits, "0")}`;
  const submit = () =>
    batch.mutate(
      { ...f, from: Number(f.from), to: Number(f.to), capacityL: Number(f.capacityL), attrs: wooden(f.kind) && Object.keys(f.attrs).length ? f.attrs : null },
      {
        onSuccess: (r) => {
          notifications.show({ color: "lichen", message: `${r.items.length} contenants créés.` });
          onClose();
        },
      },
    );
  return (
    <Modal opened onClose={onClose} title="Fûts en série" size="lg">
      <Stack component="form" aria-label="Série de contenants" onSubmit={(e) => (e.preventDefault(), submit())}>
        <SimpleGrid cols={4}>
          <TextInput label="Préfixe" value={f.prefix} onChange={(e) => setF({ ...f, prefix: e.currentTarget.value })} />
          <NumberInput label="Du n°" value={f.from} onChange={(v) => setF({ ...f, from: v === "" ? "" : Number(v) })} min={0} allowDecimal={false} />
          <NumberInput label="Au n°" value={f.to} onChange={(v) => setF({ ...f, to: v === "" ? "" : Number(v) })} min={0} allowDecimal={false} />
          <NumberInput label="Chiffres" value={f.digits} onChange={(v) => setF({ ...f, digits: Number(v) || 0 })} min={0} max={5} allowDecimal={false} />
        </SimpleGrid>
        <Text size="sm" c={count > 500 ? "brique" : "dimmed"}>
          {count ? `${count} contenant(s), de ${name(Number(f.from))} à ${name(Number(f.to))}.` : "Numéros à préciser."}
          {count > 500 && " Au plus 500 par série."}
        </Text>
        <SimpleGrid cols={2}>
          <PlaceSelect places={places} value={f.placeId} onChange={(placeId) => setF({ ...f, placeId })} canCreate />
          <Select label="Nature" data={KINDS} value={f.kind} onChange={(v) => v && setF({ ...f, kind: v as Kind })} allowDeselect={false} />
          <NumberInput label="Capacité (l)" value={f.capacityL} onChange={(v) => setF({ ...f, capacityL: v === "" ? "" : Number(v) })} min={1} thousandSeparator=" " />
          <Select label="Matériau" data={MATERIALS} value={f.material} onChange={(v) => setF({ ...f, material: v as ContainerMaterial | null })} clearable />
        </SimpleGrid>
        {wooden(f.kind) && <CaskFields value={f.attrs} onChange={(attrs) => setF({ ...f, attrs })} />}
        <TextInput type="date" label="Mise en service" value={f.since} onChange={(e) => setF({ ...f, since: e.currentTarget.value })} />
        {batch.error && <Alert color="brique">{errorMessage(batch.error)}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" loading={batch.isPending} disabled={!count || count > 500 || !f.capacityL || !f.placeId}>
            Créer {count || ""} contenant(s)
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/** Réforme : le contenant doit être vide à la date. */
export function RetireModal({ farmId, container, onClose }: { farmId: string; container: ContainerAt; onClose: () => void }) {
  const retire = useRetireContainer(farmId, container.id);
  const [day, setDay] = useState(today());
  const [reason, setReason] = useState("");
  return (
    <Modal opened onClose={onClose} title={`Réformer ${container.name}`}>
      <Stack
        component="form"
        aria-label="Réforme"
        onSubmit={(e) => {
          e.preventDefault();
          retire.mutate(
            { retiredOn: day, ...(reason.trim() ? { reason: reason.trim() } : {}) },
            {
              onSuccess: () => {
                notifications.show({ color: "lichen", message: `${container.name} réformé.` });
                onClose();
              },
            },
          );
        }}
      >
        <Text size="sm">Le contenant n'apparaîtra plus à partir de cette date ; son historique reste consultable sur la frise.</Text>
        <TextInput type="date" label="Date de réforme" value={day} onChange={(e) => setDay(e.currentTarget.value)} required />
        <TextInput label="Motif (facultatif)" value={reason} onChange={(e) => setReason(e.currentTarget.value)} />
        {retire.error && <Alert color="brique">{errorMessage(retire.error)}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" color="brique" loading={retire.isPending}>
            Réformer
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/**
 * Déplacer un contenant vers un autre lieu à une date (issue #230, D8) : son
 * contenu le suit ; au plan 3D, il est à replacer dans son nouveau bâtiment.
 */
export function MoveModal({ farmId, container, places, onClose }: { farmId: string; container: ContainerAt; places: Place[]; onClose: () => void }) {
  const move = useMoveContainer(farmId, container.id);
  const [day, setDay] = useState(today());
  const [placeId, setPlaceId] = useState("");
  const from = places.find((p) => p.id === container.placeId)?.name;
  return (
    <Modal opened onClose={onClose} title={`Déplacer ${container.name}`}>
      <Stack
        component="form"
        aria-label="Déplacement"
        onSubmit={(e) => {
          e.preventDefault();
          move.mutate(
            { placeId, on: day },
            {
              onSuccess: () => {
                notifications.show({ color: "lichen", message: `${container.name} déplacé au ${day.split("-").reverse().join("/")}.` });
                onClose();
              },
            },
          );
        }}
      >
        <Text size="sm">
          {from ? `Aujourd'hui dans « ${from} ». ` : ""}Le contenu suit le contenant. Avant la date, la frise le montre toujours à son ancien emplacement ; dans le plan 3D, il sera à replacer.
        </Text>
        <PlaceSelect label="Vers" places={places.filter((p) => p.id !== container.placeId)} value={placeId} onChange={setPlaceId} canCreate />
        <TextInput type="date" label="À partir du" value={day} onChange={(e) => setDay(e.currentTarget.value)} required />
        {move.error && <Alert color="brique">{errorMessage(move.error)}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" loading={move.isPending} disabled={!placeId}>
            Déplacer
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
