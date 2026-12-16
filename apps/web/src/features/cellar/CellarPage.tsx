import { useState } from "react";
import { Alert, Badge, Button, Drawer, Group, Paper, Progress, SimpleGrid, Stack, Table, Text, Title, UnstyledButton } from "@mantine/core";
import { TankGauge, formatLiters } from "@fourmy/ui-lyvre";
import { CASK_STATE_LABELS, CASK_TOAST_LABELS, CONTAINER_KIND_LABELS, CONTAINER_MATERIAL_LABELS, type ContainerAt } from "@fourmy/contracts";
import { useAt } from "../../app/at";
import { useCanWrite, useFarm } from "../../app/farm";
import { formatDate } from "../../app/labels";
import { useContainerContents, useSnapshot } from "../../app/queries";
import { ErrorAlert, Loading } from "../../components/states";
import { BatchModal, ContainerModal, MoveModal, RetireModal } from "./ContainerForms";
import { ContainerSheet } from "./ContainerSheet";
import { PlaceCreateModal } from "../places/PlaceCreateModal";
import { Warehouse } from "lucide-react";

/** Au-delà, un bâtiment s'affiche en tableau compact plutôt qu'en jauges. */
const GRID_MAX = 50;

const CAUSE_LABELS: Record<string, string> = {
  migration: "Reprise Ekylibre",
  intervention: "Intervention",
  purchase: "Achat",
  sale: "Vente",
  adjustment: "Ajustement",
  transfer: "Transfert",
  loss: "Perte",
};

/** Nature, numéro et bois d'un contenant, en une ligne. */
function describe(c: ContainerAt): string {
  const v = c.version;
  const a = v.attrs;
  return [
    CONTAINER_KIND_LABELS[v.kind],
    c.code && c.code !== c.name ? `n° ${c.code}` : null,
    v.material ? CONTAINER_MATERIAL_LABELS[v.material] : null,
    a?.woodOrigin,
    a?.toast ? CASK_TOAST_LABELS[a.toast] : null,
    a?.year ? String(a.year) : null,
    a?.state ? CASK_STATE_LABELS[a.state] : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

type Modal = { kind: "place" } | { kind: "create" } | { kind: "batch" } | { kind: "edit"; c: ContainerAt } | { kind: "retire"; c: ContainerAt } | { kind: "move"; c: ContainerAt } | null;

/**
 * Chai à la date de la frise (US-9, lot VI8) : contenants par bâtiment
 * (jauges, ou tableau au-delà de 50), contenu au clic ; création, série de
 * fûts, modification et réforme pour le responsable. Au clic, la fiche du
 * contenant (lot VI10b) : origine du contenu, relevés, opérations de chai.
 */
export function CellarPage() {
  const farm = useFarm();
  const { at } = useAt();
  const snap = useSnapshot(farm.id, at);
  const [selected, setSelected] = useState<string | null>(null);
  const [modal, setModal] = useState<Modal>(null);
  const owner = farm.role === "owner";
  const canWrite = useCanWrite();

  if (snap.isLoading) return <Loading />;
  if (snap.error) return <ErrorAlert error={snap.error} />;
  const s = snap.data!;
  const placeName = new Map(s.places.map((p) => [p.id, p.name]));
  const byPlace = new Map<string, typeof s.containers>();
  for (const c of s.containers) byPlace.set(c.placeId, [...(byPlace.get(c.placeId) ?? []), c]);
  const tank = s.containers.find((c) => c.id === selected);

  const places = s.places.map((p) => ({ id: p.id, name: p.name }));
  // On ne range pas un contenant dans le lieu de repli « Stock non localisé ».
  const destinations = s.places.filter((p) => p.role !== "fallback").map((p) => ({ id: p.id, name: p.name }));

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={1}>Chai</Title>
        {owner && (
          <Group gap="xs">
            <Button variant="default" onClick={() => setModal({ kind: "batch" })}>
              Fûts en série
            </Button>
            <Button onClick={() => setModal({ kind: "create" })}>
              Nouveau contenant
            </Button>
          </Group>
        )}
      </Group>
      {owner && !places.length && (
        <Alert color="paille" variant="light" title="Pas encore de bâtiment">
          <Stack gap="xs" align="flex-start">
            <Text size="sm">Créez le bâtiment du chai pour y ranger vos contenants : un clic sur la carte suffit.</Text>
            <Button size="xs" leftSection={<Warehouse size={14} />} onClick={() => setModal({ kind: "place" })}>
              Nouveau bâtiment
            </Button>
          </Stack>
        </Alert>
      )}
      {s.containers.length === 0 && <Text c="dimmed">Aucun contenant à cette date.</Text>}
      {[...byPlace].map(([placeId, tanks]) => (
        <Stack key={placeId} gap="sm">
          <Title order={3}>{placeName.get(placeId) ?? "Bâtiment"}</Title>
          {tanks.length > GRID_MAX ? (
            <Table highlightOnHover aria-label={`Contenants de ${placeName.get(placeId) ?? "bâtiment"}`}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Nom</Table.Th>
                  <Table.Th>Nature</Table.Th>
                  <Table.Th ta="right">Contenu</Table.Th>
                  <Table.Th ta="right">Capacité</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {tanks.map((c) => (
                  <Table.Tr key={c.id} onClick={() => setSelected(c.id)} style={{ cursor: "pointer" }}>
                    <Table.Td>
                      <UnstyledButton onClick={() => setSelected(c.id)} aria-label={`Contenu de ${c.name}`} fw={600}>
                        {c.name}
                      </UnstyledButton>
                    </Table.Td>
                    <Table.Td>{describe(c)}</Table.Td>
                    <Table.Td ta="right" className="lv-num">
                      {formatLiters(c.volumeL)}
                    </Table.Td>
                    <Table.Td ta="right" className="lv-num">
                      {formatLiters(c.version.capacityL)}
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          ) : (
          <SimpleGrid cols={{ base: 2, sm: 3, md: 4, lg: 6 }}>
            {tanks.map((c) => (
              <UnstyledButton key={c.id} onClick={() => setSelected(c.id)} aria-label={`Contenu de ${c.name}`}>
                <Paper p="md">
                  <Group wrap="nowrap" align="flex-end">
                    <TankGauge volumeL={c.volumeL} capacityL={c.version.capacityL} />
                    <Stack gap={0}>
                      <Text fw={700}>{c.name}</Text>
                      <Text className="lv-num" size="sm">
                        {formatLiters(c.volumeL)}
                      </Text>
                      <Text size="xs" c="dimmed">
                        sur {formatLiters(c.version.capacityL)}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {CONTAINER_KIND_LABELS[c.version.kind]}
                      </Text>
                    </Stack>
                  </Group>
                </Paper>
              </UnstyledButton>
            ))}
          </SimpleGrid>
          )}
        </Stack>
      ))}
      <Drawer opened={!!tank} onClose={() => setSelected(null)} position="right" size="md" title={tank?.name}>
        {tank && (
          <Stack>
            <Text size="sm" c="dimmed">
              {describe(tank)}
            </Text>
            {owner && (
              <Group gap="xs">
                <Button size="xs" variant="default" onClick={() => setModal({ kind: "edit", c: tank })}>
                  Modifier
                </Button>
                <Button size="xs" variant="default" onClick={() => setModal({ kind: "move", c: tank })}>
                  Déplacer
                </Button>
                <Button size="xs" variant="default" color="brique" onClick={() => setModal({ kind: "retire", c: tank })}>
                  Réformer
                </Button>
              </Group>
            )}
            <TankContents farmId={farm.id} containerId={tank.id} at={at} capacityL={tank.version.capacityL} />
            <ContainerSheet farmId={farm.id} containerId={tank.id} at={at} canOperate={canWrite} owner={owner} />
          </Stack>
        )}
      </Drawer>
      {modal?.kind === "place" && <PlaceCreateModal onClose={() => setModal(null)} />}
      {modal?.kind === "create" && <ContainerModal farmId={farm.id} places={places} onClose={() => setModal(null)} />}
      {modal?.kind === "edit" && (
        <ContainerModal farmId={farm.id} places={places} container={modal.c} onClose={() => setModal(null)} onMove={() => setModal({ kind: "move", c: modal.c })} />
      )}
      {modal?.kind === "move" && <MoveModal farmId={farm.id} container={modal.c} places={destinations} onClose={() => setModal(null)} />}
      {modal?.kind === "batch" && <BatchModal farmId={farm.id} places={places} onClose={() => setModal(null)} />}
      {modal?.kind === "retire" && (
        <RetireModal
          farmId={farm.id}
          container={modal.c}
          onClose={() => {
            setModal(null);
            setSelected(null);
          }}
        />
      )}
    </Stack>
  );
}

export function TankContents({ farmId, containerId, at, capacityL }: { farmId: string; containerId: string; at: string; capacityL: number }) {
  const contents = useContainerContents(farmId, containerId, at);
  if (contents.isLoading) return <Loading />;
  if (contents.error) return <ErrorAlert error={contents.error} />;
  const c = contents.data!;
  return (
    <Stack>
      <Text>
        <Text span className="lv-num" fw={600}>
          {formatLiters(c.volumeL)}
        </Text>{" "}
        sur {formatLiters(capacityL)} au {formatDate(at)}
      </Text>
      <Progress value={capacityL > 0 ? (Math.max(c.volumeL, 0) / capacityL) * 100 : 0} />
      {c.pureAlcoholL != null && (
        <Text size="sm">
          Alcool pur :{" "}
          <Text span className="lv-num" fw={600}>
            {formatLiters(c.pureAlcoholL)}
          </Text>
          {c.abv != null && ` · TAV ${c.abv.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} % vol`}
        </Text>
      )}
      {!!c.ignoredMovements && (
        <Alert color="paille">
          {c.ignoredMovements} mouvement(s) hors volume (kg, unité inconnue) ne sont pas comptés dans le contenu.
        </Alert>
      )}
      <Title order={4}>Composition</Title>
      {c.composition.length === 0 && <Text c="dimmed">Cuve vide.</Text>}
      {c.composition.map((p) => {
        const attrs = (p.attrs ?? {}) as { vintage?: number; varieties?: string[] };
        return (
          <Paper key={p.lotId} p="sm">
            <Group justify="space-between">
              <Text fw={600}>{p.lotCode}</Text>
              <Text className="lv-num">{Math.round(p.share * 100)} %</Text>
            </Group>
            <Group gap={4} mt={4}>
              {attrs.vintage && <Badge color="paille">Millésime {attrs.vintage}</Badge>}
              {attrs.varieties?.map((v) => (
                <Badge key={v} color="lichen">
                  {v}
                </Badge>
              ))}
            </Group>
          </Paper>
        );
      })}
      <Title order={4}>Derniers mouvements</Title>
      <Table>
        <Table.Tbody>
          {c.lastMovements.map((m, i) => (
            <Table.Tr key={i}>
              <Table.Td className="lv-num">{formatDate(m.occurredAt)}</Table.Td>
              <Table.Td className="lv-num" c={m.quantityL < 0 ? "brique" : undefined}>
                {m.quantityL > 0 ? "+" : ""}
                {formatLiters(m.quantityL)}
              </Table.Td>
              <Table.Td>{CAUSE_LABELS[m.cause] ?? m.cause}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Stack>
  );
}
