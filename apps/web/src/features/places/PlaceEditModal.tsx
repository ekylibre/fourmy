import { useMemo, useState } from "react";
import { Alert, Button, Grid, Group, Modal, NumberInput, SegmentedControl, Select, Stack, Text, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import type { Polygon } from "geojson";
import { areaM2 } from "@fourmy/carto";
import { PLACE_KIND_LABELS, PLACE_USAGE_LABELS, type PlaceAt, type PlaceKind, type PlaceUsage } from "@fourmy/contracts";

const USAGES = Object.entries(PLACE_USAGE_LABELS).map(([value, label]) => ({ value, label }));
import { useFarm } from "../../app/farm";
import { MapBoundary } from "../../components/MapBoundary";
import { errorMessage } from "../../components/RouteError";
import { PlaceMap } from "./PlaceMap";
import { placeShapes } from "./PlaceCreateModal";
import { useWritePlaceVersion } from "./queries";

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Modifier un lieu à une date d'effet (issue #230, F13) : nature, bâtiment,
 * hauteur, contour. Le premier jour de la version en cours corrige la
 * version ; une date plus tard en ouvre une nouvelle, l'ancienne reste
 * visible sur la frise.
 */
export function PlaceEditModal({ place, places, onClose }: { place: PlaceAt; places: PlaceAt[]; onClose: () => void }) {
  const farm = useFarm();
  const write = useWritePlaceVersion(farm.id);
  const v = place.version;
  const start = v.valid.lower.slice(0, 10);
  const [on, setOn] = useState(today() < start ? start : today());
  const [kind, setKind] = useState<PlaceKind>(v.kind);
  const [parentId, setParentId] = useState<string | null>(v.parentId ?? null);
  const [heightM, setHeightM] = useState<number | "">(v.heightM ?? "");
  const [usage, setUsage] = useState<PlaceUsage | null>(v.usage ?? null);
  const [shape, setShape] = useState<Polygon | null>(null);
  const initial = useMemo(() => (v.footprint?.type === "Polygon" ? (v.footprint as unknown as Polygon) : null), [v.footprint]);
  const [redraw, setRedraw] = useState(!initial);
  const buildings = places.filter((p) => p.version.kind === "building" && p.id !== place.id);
  const others = placeShapes(places.filter((p) => p.id !== place.id));

  const submit = () =>
    write.mutate(
      {
        id: place.id,
        on,
        ...(kind !== v.kind ? { kind } : {}),
        ...(kind === "building" ? { parentId: null } : parentId !== (v.parentId ?? null) ? { parentId } : {}),
        ...(heightM !== (v.heightM ?? "") ? { heightM: heightM === "" ? null : Number(heightM) } : {}),
        ...(usage !== (v.usage ?? null) ? { usage } : {}),
        ...(shape ? { footprint: { type: "Polygon" as const, coordinates: shape.coordinates as [number, number][][] } } : {}),
      },
      {
        onSuccess: () => {
          notifications.show({ color: "lichen", message: on === start ? "Lieu corrigé." : `Lieu modifié à partir du ${on.split("-").reverse().join("/")}.` });
          onClose();
        },
      },
    );

  return (
    <Modal opened onClose={onClose} title={`Modifier ${place.name}`} size="80rem">
      <Grid>
        <Grid.Col span={{ base: 12, md: 7 }}>
          <MapBoundary>
            <PlaceMap places={others} initial={redraw ? null : initial} drawing={redraw} onDrawn={setShape} focus={initial} />
          </MapBoundary>
          <Text size="xs" c="dimmed" mt={4}>
            {redraw ? "Cliquez les sommets du nouveau contour ; cliquez le premier point pour fermer." : "Déplacez le contour ou tirez ses sommets."}
          </Text>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 5 }}>
          <Stack component="form" aria-label="Modifier le lieu" onSubmit={(e) => (e.preventDefault(), submit())}>
            <TextInput
              type="date"
              label="À partir du"
              description={`Le ${start.split("-").reverse().join("/")} (début de la version en cours) : correction. Plus tard : nouvelle version.`}
              value={on}
              min={start}
              onChange={(e) => setOn(e.currentTarget.value)}
            />
            <SegmentedControl
              aria-label="Nature"
              value={kind}
              onChange={(k) => setKind(k as PlaceKind)}
              data={(["building", "room", "storage"] as const).map((k) => ({ value: k, label: PLACE_KIND_LABELS[k] }))}
            />
            {kind !== "building" && (
              <Select
                label={kind === "room" ? "Dans le bâtiment" : "Dans le bâtiment (facultatif)"}
                data={buildings.map((b) => ({ value: b.id, label: b.name }))}
                value={parentId}
                onChange={setParentId}
                clearable={kind === "storage"}
              />
            )}
            {kind === "building" && (
              <NumberInput label="Hauteur (m)" description="Sans hauteur, 6 m dans le plan 3D." value={heightM} onChange={(x) => setHeightM(x === "" ? "" : Number(x))} min={1} max={100} decimalScale={1} />
            )}
            {kind === "building" && (
              <Select
                label="Usage"
                description="Décide de la ZNT : habitation (règle riverains), élevage (réglage de la ferme), sinon aucune."
                data={USAGES}
                value={usage}
                onChange={(x) => setUsage(x as PlaceUsage | null)}
                clearable
                placeholder="Non renseigné"
              />
            )}
            <Group gap="xs">
              <Button variant="default" size="xs" onClick={() => (setRedraw(!redraw), setShape(null))} disabled={!initial && redraw}>
                {redraw ? "Garder le contour" : "Redessiner le contour"}
              </Button>
              {shape && <Text size="sm">Nouveau contour : {Math.round(areaM2(shape)).toLocaleString("fr-FR")} m²</Text>}
            </Group>
            {write.error && <Alert color="brique">{errorMessage(write.error)}</Alert>}
            <Group justify="flex-end">
              <Button variant="default" onClick={onClose}>
                Annuler
              </Button>
              <Button type="submit" loading={write.isPending}>
                Enregistrer
              </Button>
            </Group>
          </Stack>
        </Grid.Col>
      </Grid>
    </Modal>
  );
}
