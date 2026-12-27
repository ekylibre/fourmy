import { useMemo, useState } from "react";
import { Alert, Badge, Box, Button, Grid, Group, Loader, Modal, NumberInput, Radio, SegmentedControl, Select, Stack, Text, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { MousePointerClick, Pentagon } from "lucide-react";
import type { Polygon } from "geojson";
import { areaM2 } from "@fourmy/carto";
import { PLACE_KIND_LABELS, PLACE_USAGE_LABELS, type PlaceAt, type PlaceIdentify, type PlaceKind, type PlaceUsage } from "@fourmy/contracts";
import { useAt } from "../../app/at";
import { useFarm } from "../../app/farm";
import { useSnapshot } from "../../app/queries";
import { MapBoundary } from "../../components/MapBoundary";
import { errorMessage } from "../../components/RouteError";
import { PlaceMap, type PlaceMapShape } from "./PlaceMap";
import { PLACE_MAP_COLORS } from "./placeMapColors";
import { identifyPlace, useCreatePlace } from "./queries";

const today = () => new Date().toISOString().slice(0, 10);
const USAGES = Object.entries(PLACE_USAGE_LABELS).map(([value, label]) => ({ value, label }));
const m2 = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} m²`;

/** Pastille de couleur de la carte ; trait plein ou pointillé, comme le contour. */
function Swatch({ color, dashed = false }: { color: string; dashed?: boolean }) {
  return (
    <Box
      component="span"
      aria-hidden
      style={{ display: "inline-block", width: 14, height: 10, flex: "none", borderRadius: 2, border: `2px ${dashed ? "dashed" : "solid"} ${color}`, background: `${color}55` }}
    />
  );
}

/** Légende de la carte du nouveau bâtiment (retour de recette du 27/12). */
function MapLegend({ proposals }: { proposals: number }) {
  return (
    <Group gap="md" mt={4} aria-label="Légende de la carte">
      {proposals > 0 && (
        <Group gap={6}>
          <Swatch color={PLACE_MAP_COLORS.chosen} />
          <Text size="xs">Bâtiment retenu</Text>
        </Group>
      )}
      {proposals > 1 && (
        <Group gap={6}>
          <Swatch color={PLACE_MAP_COLORS.proposal} dashed />
          <Text size="xs">Autres bâtiments IGN (cliquez pour le retenir)</Text>
        </Group>
      )}
      <Group gap={6}>
        <Swatch color={PLACE_MAP_COLORS.place} />
        <Text size="xs">Déjà dans Fourmy</Text>
      </Group>
    </Group>
  );
}

/** Lieux de la ferme qui ont un contour, pour la carte. */
export function placeShapes(places: PlaceAt[]): PlaceMapShape[] {
  return places
    .filter((p) => p.version.footprint?.type === "Polygon")
    .map((p) => ({ id: p.id, name: p.name, footprint: p.version.footprint as unknown as Polygon }));
}

/**
 * Nouveau bâtiment, local ou lieu de stockage (issue #230, F1 à F7) : nature
 * et nom, puis position (clic sur un bâtiment IGN ou contour dessiné), hauteur
 * et mise en service. Un bâtiment a toujours un contour ; un local, un
 * bâtiment parent.
 */
export function PlaceCreateModal({
  defaultKind = "building",
  defaultParentId = null,
  onCreated,
  onClose,
}: {
  defaultKind?: PlaceKind;
  defaultParentId?: string | null;
  onCreated?: (place: PlaceAt) => void;
  onClose: () => void;
}) {
  const farm = useFarm();
  const { at } = useAt();
  const snap = useSnapshot(farm.id, at);
  const places = useMemo(() => snap.data?.places ?? [], [snap.data]);
  const buildings = places.filter((p) => p.version.kind === "building");
  const create = useCreatePlace(farm.id);

  const [kind, setKind] = useState<PlaceKind>(defaultKind);
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState<string | null>(defaultParentId);
  const [found, setFound] = useState<PlaceIdentify | null>(null);
  const [looking, setLooking] = useState(false);
  const [lookError, setLookError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [drawn, setDrawn] = useState<Polygon | null>(null);
  const [heightM, setHeightM] = useState<number | "">("");
  const [usage, setUsage] = useState<PlaceUsage | null>(null);
  const [since, setSince] = useState(today());

  const proposal = found?.ign.find((b) => b.ignId === chosen) ?? null;
  const footprint: Polygon | null = drawing ? drawn : ((proposal?.footprint as unknown as Polygon | undefined) ?? null);
  const parent = places.find((p) => p.id === parentId);
  const duplicate = name.trim() && places.some((p) => p.name.trim().toLowerCase() === name.trim().toLowerCase());

  const identify = async (lngLat: { lng: number; lat: number }) => {
    if (kind !== "building") return;
    setLooking(true);
    setLookError(null);
    try {
      const r = await identifyPlace(farm.id, lngLat);
      setFound(r);
      const first = r.ign.find((b) => !b.knownPlaceId) ?? r.ign[0];
      setChosen(first?.ignId ?? null);
      if (first?.heightM) setHeightM(first.heightM);
    } catch (e) {
      setLookError(errorMessage(e));
    } finally {
      setLooking(false);
    }
  };

  /** Retient un bâtiment IGN proposé (liste ou carte) et reprend sa hauteur. */
  const choose = (id: string) => {
    setChosen(id);
    const b = found?.ign.find((x) => x.ignId === id);
    if (b?.heightM) setHeightM(b.heightM);
  };

  const ready = name.trim() && (kind !== "building" || footprint) && (kind !== "room" || parentId);
  const submit = () =>
    create.mutate(
      {
        name: name.trim(),
        kind,
        parentId: kind === "building" ? null : parentId,
        since,
        footprint: footprint ? { type: "Polygon", coordinates: footprint.coordinates as [number, number][][] } : null,
        heightM: kind === "building" && heightM !== "" ? Number(heightM) : null,
        usage: kind === "building" ? usage : null,
        ignId: !drawing && proposal ? proposal.ignId : null,
      },
      {
        onSuccess: (place) => {
          notifications.show({ color: "lichen", message: `${PLACE_KIND_LABELS[kind]} « ${place.name} » créé.` });
          onCreated?.(place);
          onClose();
        },
      },
    );

  const proposals: PlaceMapShape[] = drawing ? [] : (found?.ign ?? []).map((b) => ({ id: b.ignId, footprint: b.footprint as unknown as Polygon }));

  return (
    <Modal opened onClose={onClose} title={`Nouveau ${PLACE_KIND_LABELS[kind].toLowerCase()}`} size="80rem">
      <Grid>
        <Grid.Col span={{ base: 12, md: 7 }}>
          <MapBoundary>
            <PlaceMap
              places={placeShapes(places)}
              proposals={proposals}
              chosen={chosen}
              drawing={drawing}
              onMapClick={kind === "building" ? (ll) => void identify(ll) : undefined}
              onProposalClick={kind === "building" ? choose : undefined}
              onDrawn={setDrawn}
              focus={kind !== "building" && parent?.version.footprint ? (parent.version.footprint as unknown as Polygon) : null}
            />
          </MapBoundary>
          <Group gap={6} mt={4}>
            {drawing ? <Pentagon size={14} aria-hidden /> : <MousePointerClick size={14} aria-hidden />}
            <Text size="xs" c="dimmed">
              {drawing
                ? "Cliquez les sommets du contour ; cliquez le premier point pour fermer."
                : kind === "building"
                  ? "Cliquez sur le bâtiment : Fourmy propose son contour et sa hauteur (BD TOPO de l'IGN)."
                  : "Le contour est facultatif pour un local ou un lieu de stockage."}
            </Text>
          </Group>
          {kind === "building" && !drawing && <MapLegend proposals={proposals.length} />}
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 5 }}>
          <Stack component="form" aria-label="Nouveau lieu" onSubmit={(e) => (e.preventDefault(), ready && submit())}>
            <SegmentedControl
              aria-label="Nature"
              value={kind}
              onChange={(v) => {
                setKind(v as PlaceKind);
                setDrawing(false);
                setDrawn(null);
              }}
              data={(["building", "room", "storage"] as const).map((k) => ({ value: k, label: PLACE_KIND_LABELS[k] }))}
            />
            <TextInput label="Nom" value={name} onChange={(e) => setName(e.currentTarget.value)} required data-autofocus />
            {duplicate && (
              <Alert color="paille" variant="light">
                Un lieu porte déjà ce nom.
              </Alert>
            )}
            {kind !== "building" && (
              <Select
                label={kind === "room" ? "Dans le bâtiment" : "Dans le bâtiment (facultatif)"}
                data={buildings.map((b) => ({ value: b.id, label: b.name }))}
                value={parentId}
                onChange={setParentId}
                clearable={kind === "storage"}
                required={kind === "room"}
                nothingFoundMessage="Aucun bâtiment : créez-le d'abord."
              />
            )}
            {kind === "building" && !drawing && (
              <Stack gap="xs">
                {looking && (
                  <Group gap="xs">
                    <Loader size="xs" />
                    <Text size="sm">Recherche des bâtiments IGN…</Text>
                  </Group>
                )}
                {lookError && <Alert color="brique">{lookError}</Alert>}
                {found?.ignUnavailable && (
                  <Alert color="paille" variant="light">
                    L'IGN ne répond pas : dessinez le contour du bâtiment.
                  </Alert>
                )}
                {found && !found.ignUnavailable && found.ign.length === 0 && (
                  <Alert color="paille" variant="light">
                    Aucun bâtiment IGN à cet endroit (construction récente ?) : dessinez son contour.
                  </Alert>
                )}
                {found && found.ign.length > 0 && (
                  <Radio.Group label="Bâtiment IGN" value={chosen} onChange={choose}>
                    <Stack gap={6} mt={4}>
                      {found.ign.map((b) => {
                        const known = b.knownPlaceId ? places.find((p) => p.id === b.knownPlaceId) : null;
                        return (
                          <Radio
                            key={b.ignId}
                            value={b.ignId}
                            label={
                              <Group gap={6}>
                                <Swatch color={b.ignId === chosen ? PLACE_MAP_COLORS.chosen : PLACE_MAP_COLORS.proposal} dashed={b.ignId !== chosen} />
                                <span>
                                  {m2(b.areaM2)}
                                  {b.heightM ? ` · ${b.heightM.toLocaleString("fr-FR")} m de haut` : ""}
                                </span>
                                {known && (
                                  <Badge size="xs" variant="light" color="gray">
                                    déjà dans Fourmy : {known.name}
                                  </Badge>
                                )}
                                {b.partial && (
                                  <Badge size="xs" variant="light" color="paille">
                                    plus grand morceau
                                  </Badge>
                                )}
                              </Group>
                            }
                          />
                        );
                      })}
                    </Stack>
                  </Radio.Group>
                )}
              </Stack>
            )}
            <Group gap="xs">
              <Button
                variant={drawing ? "filled" : "default"}
                leftSection={<Pentagon size={14} />}
                onClick={() => {
                  setDrawing(!drawing);
                  setDrawn(null);
                }}
              >
                {drawing ? "Reprendre le clic sur la carte" : kind === "building" ? "Dessiner le contour" : "Dessiner le contour (facultatif)"}
              </Button>
              {drawing && drawn && <Text size="sm">Contour dessiné : {m2(areaM2(drawn))}</Text>}
            </Group>
            {kind === "building" && (
              <NumberInput
                label="Hauteur (m)"
                description="Pour le plan 3D ; sans hauteur, 6 m."
                value={heightM}
                onChange={(v) => setHeightM(v === "" ? "" : Number(v))}
                min={1}
                max={100}
                decimalScale={1}
              />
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
            <TextInput type="date" label="Mise en service" value={since} onChange={(e) => setSince(e.currentTarget.value)} />
            {create.error && <Alert color="brique">{errorMessage(create.error)}</Alert>}
            <Group justify="flex-end">
              <Button variant="default" onClick={onClose}>
                Annuler
              </Button>
              <Button type="submit" loading={create.isPending} disabled={!ready}>
                Créer
              </Button>
            </Group>
          </Stack>
        </Grid.Col>
      </Grid>
    </Modal>
  );
}
