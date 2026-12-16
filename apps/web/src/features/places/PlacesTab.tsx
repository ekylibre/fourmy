import { useMemo, useState } from "react";
import { ActionIcon, Alert, Badge, Button, Group, Menu, Modal, Paper, Stack, Table, Text, TextInput, Title } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { MoreHorizontal, Plus } from "lucide-react";
import type { Polygon } from "geojson";
import { areaM2 } from "@fourmy/carto";
import { PLACE_KIND_LABELS, PLACE_USAGE_LABELS, type PlaceAt } from "@fourmy/contracts";
import { useAt } from "../../app/at";
import { useFarm } from "../../app/farm";
import { useSnapshot } from "../../app/queries";
import { MapBoundary } from "../../components/MapBoundary";
import { errorMessage } from "../../components/RouteError";
import { ErrorAlert, Loading } from "../../components/states";
import { PlaceCreateModal, placeShapes } from "./PlaceCreateModal";
import { PlaceEditModal } from "./PlaceEditModal";
import { PlaceMap } from "./PlaceMap";
import { PlaceRetireModal } from "./PlaceRetireModal";
import { useDeletePlace, useRenamePlace } from "./queries";

type Row = { place: PlaceAt; depth: number };

/** Bâtiments d'abord, leurs locaux et stockages en dessous, puis les lieux sans bâtiment. */
export function placeTree(places: PlaceAt[]): Row[] {
  const byParent = new Map<string, PlaceAt[]>();
  for (const p of places) if (p.version.parentId) byParent.set(p.version.parentId, [...(byParent.get(p.version.parentId) ?? []), p]);
  const ids = new Set(places.map((p) => p.id));
  const rows: Row[] = [];
  const top = places.filter((p) => !p.version.parentId || !ids.has(p.version.parentId));
  const order = { building: 0, storage: 1, room: 2 } as const;
  for (const p of [...top].sort((a, b) => order[a.version.kind] - order[b.version.kind] || a.name.localeCompare(b.name, "fr"))) {
    rows.push({ place: p, depth: 0 });
    for (const c of byParent.get(p.id) ?? []) rows.push({ place: c, depth: 1 });
  }
  return rows;
}

export function RenameModal({ place, onClose }: { place: PlaceAt; onClose: () => void }) {
  const farm = useFarm();
  const rename = useRenamePlace(farm.id);
  const [name, setName] = useState(place.name);
  return (
    <Modal opened onClose={onClose} title={`Renommer ${place.name}`}>
      <Stack
        component="form"
        aria-label="Renommer le lieu"
        onSubmit={(e) => {
          e.preventDefault();
          rename.mutate({ id: place.id, name: name.trim() }, { onSuccess: () => (notifications.show({ color: "lichen", message: "Lieu renommé." }), onClose()) });
        }}
      >
        <TextInput label="Nouveau nom" value={name} onChange={(e) => setName(e.currentTarget.value)} required data-autofocus />
        <Text size="xs" c="dimmed">
          Le nouveau nom s'affiche partout, interventions passées comprises.
        </Text>
        {rename.error && <Alert color="brique">{errorMessage(rename.error)}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" loading={rename.isPending} disabled={!name.trim() || name.trim() === place.name}>
            Renommer
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/**
 * Ma ferme › Bâtiments (issue #230, F8) : bâtiments, locaux et lieux de
 * stockage à la date de la frise, avec leurs contenants. Le propriétaire les
 * crée, renomme, modifie et supprime ; les autres les consultent.
 */
export function PlacesTab() {
  const farm = useFarm();
  const owner = farm.role === "owner";
  const { at } = useAt();
  const snap = useSnapshot(farm.id, at);
  const remove = useDeletePlace(farm.id);
  const [modal, setModal] = useState<{ kind: "create" } | { kind: "rename" | "edit" | "retire"; place: PlaceAt } | null>(null);
  const places = useMemo(() => snap.data?.places ?? [], [snap.data]);
  const tanks = useMemo(() => {
    const n = new Map<string, number>();
    for (const c of snap.data?.containers ?? []) n.set(c.placeId, (n.get(c.placeId) ?? 0) + 1);
    return n;
  }, [snap.data]);

  if (snap.isLoading) return <Loading />;
  if (snap.error) return <ErrorAlert error={snap.error} />;
  const rows = placeTree(places);

  const del = (p: PlaceAt) =>
    remove.mutate(p.id, {
      onSuccess: () => notifications.show({ color: "lichen", message: `« ${p.name} » supprimé.` }),
      onError: (e) => notifications.show({ color: "brique", message: errorMessage(e) }),
    });

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Bâtiments et lieux de stockage</Title>
        {owner && (
          <Button leftSection={<Plus size={14} />} onClick={() => setModal({ kind: "create" })}>
            Nouveau lieu
          </Button>
        )}
      </Group>
      {!rows.length ? (
        <Text c="dimmed">Aucun bâtiment à cette date.{owner ? " Créez le premier : un clic sur la carte suffit." : ""}</Text>
      ) : (
        <Table aria-label="Bâtiments et lieux de stockage" highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Nom</Table.Th>
              <Table.Th>Nature</Table.Th>
              <Table.Th ta="right">Surface au sol</Table.Th>
              <Table.Th>Usage</Table.Th>
              <Table.Th ta="right">Hauteur</Table.Th>
              <Table.Th ta="right">Contenants</Table.Th>
              {owner && <Table.Th w={40} />}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map(({ place: p, depth }) => {
              const shape = p.version.footprint?.type === "Polygon" ? (p.version.footprint as unknown as Polygon) : null;
              return (
                <Table.Tr key={p.id}>
                  <Table.Td pl={depth ? 32 : undefined}>
                    <Group gap={6}>
                      <span>{p.name}</span>
                      {p.role === "fallback" && (
                        <Badge size="xs" variant="light" color="gray">
                          créé par Fourmy
                        </Badge>
                      )}
                      {p.version.source === "ign" && (
                        <Badge size="xs" variant="light" color="gray">
                          IGN
                        </Badge>
                      )}
                    </Group>
                  </Table.Td>
                  <Table.Td>{PLACE_KIND_LABELS[p.version.kind]}</Table.Td>
                  <Table.Td ta="right">{shape ? `${Math.round(areaM2(shape)).toLocaleString("fr-FR")} m²` : "—"}</Table.Td>
                  <Table.Td>{p.version.usage ? PLACE_USAGE_LABELS[p.version.usage] : "—"}</Table.Td>
                  <Table.Td ta="right">{p.version.heightM ? `${p.version.heightM.toLocaleString("fr-FR")} m` : p.version.kind === "building" ? "6 m (estimée)" : "—"}</Table.Td>
                  <Table.Td ta="right">{tanks.get(p.id) ?? 0}</Table.Td>
                  {owner && (
                    <Table.Td>
                      <Menu position="bottom-end">
                        <Menu.Target>
                          <ActionIcon variant="subtle" aria-label={`Actions sur ${p.name}`}>
                            <MoreHorizontal size={16} />
                          </ActionIcon>
                        </Menu.Target>
                        <Menu.Dropdown>
                          <Menu.Item onClick={() => setModal({ kind: "rename", place: p })}>Renommer</Menu.Item>
                          <Menu.Item onClick={() => setModal({ kind: "edit", place: p })}>Modifier</Menu.Item>
                          {p.role !== "fallback" && <Menu.Item onClick={() => setModal({ kind: "retire", place: p })}>Retirer…</Menu.Item>}
                          <Menu.Item color="brique" onClick={() => del(p)}>
                            Supprimer
                          </Menu.Item>
                        </Menu.Dropdown>
                      </Menu>
                    </Table.Td>
                  )}
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      )}
      {places.some((p) => p.version.footprint) && (
        <Paper withBorder style={{ overflow: "hidden" }}>
          <MapBoundary>
            <PlaceMap places={placeShapes(places)} height={360} />
          </MapBoundary>
        </Paper>
      )}
      <Text size="xs" c="dimmed">
        « Supprimer » n'est possible que pour un lieu que rien ne cite (créé par erreur). Un lieu qui a servi se retire à une date : « Retirer… ».
      </Text>
      {modal?.kind === "create" && <PlaceCreateModal onClose={() => setModal(null)} />}
      {modal?.kind === "rename" && <RenameModal place={modal.place} onClose={() => setModal(null)} />}
      {modal?.kind === "retire" && <PlaceRetireModal place={modal.place} places={places} onClose={() => setModal(null)} />}
      {modal?.kind === "edit" && <PlaceEditModal place={modal.place} places={places} onClose={() => setModal(null)} />}
    </Stack>
  );
}
