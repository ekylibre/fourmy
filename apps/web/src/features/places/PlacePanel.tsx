import { useState } from "react";
import { Badge, Button, Group, Loader, Paper, Stack, Text, Title } from "@mantine/core";
import { PLACE_KIND_LABELS, PLACE_USAGE_LABELS, type PlaceAt } from "@fourmy/contracts";
import { useFarm } from "../../app/farm";
import { formatLiters } from "@fourmy/ui-lyvre";
import { PlaceEditModal } from "./PlaceEditModal";
import { PlaceRetireModal } from "./PlaceRetireModal";
import { RenameModal } from "./PlacesTab";
import { usePlaceSummary } from "./queries";

/**
 * Panneau d'un lieu choisi sur la carte (issue #230, F8) : nature, contenants,
 * stock et locaux à la date de la frise ; actions du propriétaire.
 */
export function PlacePanel({ place, places, at, onClose }: { place: PlaceAt; places: PlaceAt[]; at: string; onClose: () => void }) {
  const farm = useFarm();
  const owner = farm.role === "owner";
  const summary = usePlaceSummary(farm.id, place.id, at);
  const [modal, setModal] = useState<"rename" | "edit" | "retire" | null>(null);
  const parent = place.version.parentId ? places.find((p) => p.id === place.version.parentId) : null;
  const s = summary.data;
  return (
    <Paper p="md" aria-label={`Lieu ${place.name}`}>
      <Stack gap="xs">
        <Group justify="space-between" wrap="nowrap">
          <Title order={4}>{place.name}</Title>
          <Badge variant="light" color="ardoise">
            {PLACE_KIND_LABELS[place.version.kind]}
          </Badge>
        </Group>
        {parent && <Text size="sm">Dans « {parent.name} »</Text>}
        {place.version.kind === "building" && (
          <Text size="sm" c="dimmed">
            {place.version.heightM ? `${place.version.heightM.toLocaleString("fr-FR")} m de haut` : "Hauteur estimée à 6 m"}
            {place.version.usage ? ` · ${PLACE_USAGE_LABELS[place.version.usage]}` : ""}
          </Text>
        )}
        {summary.isLoading && <Loader size="xs" />}
        {s && (
          <>
            <Text size="sm">
              {s.containers.length
                ? `${s.containers.length} contenant(s) : ${s.containers
                    .slice(0, 6)
                    .map((c) => `${c.name} (${formatLiters(c.volumeL)})`)
                    .join(", ")}${s.containers.length > 6 ? "…" : ""}`
                : "Aucun contenant."}
            </Text>
            {s.stock.length > 0 && (
              <Text size="sm">
                Stock : {s.stock.map((x) => `${x.articleName} ${x.quantity.toLocaleString("fr-FR")} ${x.unit}`).join(" · ")}
              </Text>
            )}
            {s.children.length > 0 && <Text size="sm">Locaux : {s.children.map((c) => c.name).join(", ")}</Text>}
          </>
        )}
        <Group gap="xs">
          {owner && (
            <>
              <Button size="xs" variant="default" onClick={() => setModal("rename")}>
                Renommer
              </Button>
              <Button size="xs" variant="default" onClick={() => setModal("edit")}>
                Modifier
              </Button>
              {place.role !== "fallback" && (
                <Button size="xs" variant="default" color="brique" onClick={() => setModal("retire")}>
                  Retirer…
                </Button>
              )}
            </>
          )}
          <Button size="xs" variant="subtle" onClick={onClose}>
            Fermer
          </Button>
        </Group>
      </Stack>
      {modal === "rename" && <RenameModal place={place} onClose={() => setModal(null)} />}
      {modal === "edit" && <PlaceEditModal place={place} places={places} onClose={() => setModal(null)} />}
      {modal === "retire" && (
        <PlaceRetireModal
          place={place}
          places={places}
          onClose={() => {
            setModal(null);
            onClose();
          }}
        />
      )}
    </Paper>
  );
}
