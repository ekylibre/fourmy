import { useArea, useMapPrefs } from "../../app/prefs";
import { useMemo, useState } from "react";
import { Link, useLocation } from "react-router";
import { Pencil, PencilRuler, Warehouse } from "lucide-react";
import { Badge, Button, Grid, Group, Paper, SegmentedControl, Select, Stack, Switch, Table, Text, Title } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import type { FeatureCollection, Geometry } from "geojson";
import type { TrackCoverage, TrackReplay } from "@fourmy/contracts";
import { api, farmPath } from "../../app/api";
import { useAt } from "../../app/at";
import { useFarm } from "../../app/farm";
import { formatDate, NATURE_COLORS, NATURE_LABELS } from "../../app/labels";
import { useSnapshot } from "../../app/queries";
import { ErrorAlert, Loading } from "../../components/states";
import { MapBoundary } from "../../components/MapBoundary";
import { ParcelMap, type Basemap } from "./ParcelMap";
import { PlaceCreateModal } from "../places/PlaceCreateModal";
import { PlacePanel } from "../places/PlacePanel";
import { ParcelDelays } from "./ParcelDelays";
import { RenameParcelDialog } from "../parcels/RenameDialogs";
import { parcelOptionsFilter, useParcelIndex } from "../parcels/parcelSearch";
import { indexColor, PLACE_KIND_LABELS } from "@fourmy/contracts";
import { byParcel, imageFor, useParcelIndicesAt, useRemoteSensingStatus, useSatelliteLayer, useVegetationIndex } from "../remote-sensing/remote-sensing";
import { ParcelIndex, SatelliteControl } from "../remote-sensing/SatelliteControl";
import { useVineLayers } from "../vine/queries";
import { NO_VINE_COLOR, VINE_LAYER_LABELS, vineLayer, type VineLayerMode } from "../vine/vineLayers";

/** Carte 2D : parcellaire à la date de la frise, bâtiments, trace GPS du jour (US-1). */
export function MapPage() {
  const area = useArea();
  const farm = useFarm();
  const location = useLocation();
  const { at, day } = useAt();
  const snap = useSnapshot(farm.id, at);
  // Le fond de la ferme par défaut (E9) ; un choix ici reste propre à cet écran.
  const mapPrefs = useMapPrefs();
  const [chosenBasemap, setBasemap] = useState<Basemap | null>(null);
  const basemap = chosenBasemap ?? mapPrefs.basemap;
  const [selected, setSelected] = useState<Record<string, unknown> | null>(null);
  const [equipment, setEquipment] = useState<string | null>(null);
  const [showTrack, setShowTrack] = useState(false);
  const [renaming, setRenaming] = useState(false);
  // Bâtiments et lieux de stockage (issue #230) : lieu choisi, création.
  const [placeId, setPlaceId] = useState<string | null>(null);
  const [creatingPlace, setCreatingPlace] = useState(false);
  // Recherche d'une parcelle par son nom, ou celui d'une culture ou d'une plantation (issue #221).
  const parcelIndex = useParcelIndex(farm.id);
  const [showLandscape, setShowLandscape] = useState(true);
  // Couches viticoles (lot VI6) : cépage, âge, produit, d'après les plantations du CVI.
  const vine = useVineLayers(farm.id, day);
  const [vineMode, setVineMode] = useState<VineLayerMode | "none">("none");
  const vineColors = useMemo(() => (vine.data?.length && vineMode !== "none" ? vineLayer(vine.data, vineMode) : null), [vine.data, vineMode]);
  const vineOf = useMemo(() => new Map((vine.data ?? []).map((l) => [l.landParcelId, l])), [vine.data]);
  // Éléments du paysage déclarés à la PAC (import TelePAC) : haies, arbres, mares, ZDH.
  const landscape = useQuery({
    queryKey: ["landscape-features", farm.id],
    queryFn: () => api.get<FeatureCollection>(farmPath(farm.id, "/landscape-features")),
    staleTime: 5 * 60_000,
  });
  const [sat, setSat] = useSatelliteLayer();
  const rsStatus = useRemoteSensingStatus(farm.id);
  const rsEnabled = rsStatus.data?.enabled ?? false;
  const [idx, setIdx] = useVegetationIndex();
  // L'indice choisi colore les parcelles ; l'image drapée reste celle du NDVI.
  const index = sat === "parcels" ? idx : "ndvi";
  const rs = useParcelIndicesAt(farm.id, day, rsEnabled, index);

  const from = new Date(`${day}T00:00:00`).toISOString();
  const to = new Date(Date.parse(`${day}T00:00:00`) + 86_400_000).toISOString();
  const q = `equipment=${equipment}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&road=1`;
  const track = useQuery({
    queryKey: ["track", farm.id, equipment, day],
    enabled: showTrack && !!equipment,
    queryFn: () => api.get<TrackReplay>(farmPath(farm.id, `/tracks?${q}`)),
  });
  const coverage = useQuery({
    queryKey: ["coverage", farm.id, equipment, day],
    enabled: showTrack && !!equipment,
    queryFn: () => api.get<TrackCoverage>(farmPath(farm.id, `/tracks/coverage?${q}`)),
  });

  const layers = useMemo(() => {
    const s = snap.data;
    if (!s) return null;
    const nature = new Map(s.productions.map((p) => [p.landParcelId, p.nature]));
    const ndvi = byParcel(rs.data);
    // « Par parcelle » : couleur de sa dernière valeur exploitable de l'indice ; gris sans mesure.
    const colorOf = (id: string) => {
      if (vineColors) return vineColors.colorOf.get(id) ?? NO_VINE_COLOR;
      if (sat !== "parcels") return NATURE_COLORS[nature.get(id) ?? "none"];
      const v = ndvi.get(id);
      return v && v.mean !== null && (v.status === "ok" || v.status === "stale") ? indexColor(index, v.mean) : "#8A948E";
    };
    const parcels: FeatureCollection = {
      type: "FeatureCollection",
      features: s.landParcels.map((p) => ({
        type: "Feature",
        geometry: p.version.shape as unknown as Geometry,
        properties: {
          id: p.id,
          name: p.name,
          areaM2: p.version.areaM2,
          nature: nature.get(p.id) ?? "none",
          color: colorOf(p.id),
          // Cépage : plantations du CVI d'abord, sinon la donnée viticole reprise d'Ekylibre.
          variety: vineOf.get(p.id)?.dominantVariety ?? p.version.viti?.variety ?? null,
        },
      })),
    };
    const places: FeatureCollection = {
      type: "FeatureCollection",
      features: s.places
        .filter((p) => p.version.footprint)
        .map((p) => ({ type: "Feature", geometry: p.version.footprint as unknown as Geometry, properties: { id: p.id, name: p.name } })),
    };
    return { parcels, places };
  }, [snap.data, rs.data, sat, index, vineColors, vineOf]);
  const satellite = imageFor(rs.data, sat);
  const selectedIndex = selected ? byParcel(rs.data).get(String(selected.id)) : undefined;

  const trackLayer = useMemo<FeatureCollection>(() => {
    const samples = showTrack ? (track.data?.samples ?? []) : [];
    return {
      type: "FeatureCollection",
      features: samples.slice(1).map((s, i) => ({
        type: "Feature",
        geometry: { type: "LineString", coordinates: [[samples[i]![1], samples[i]![2]], [s[1], s[2]]] },
        properties: { working: samples[i]![3] === true },
      })),
    };
  }, [track.data, showTrack]);

  if (snap.isLoading) return <Loading />;
  if (snap.error) return <ErrorAlert error={snap.error} />;
  const s = snap.data!;

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={1}>Carte au {formatDate(at)}</Title>
        <Group>
        {farm.role === "owner" && (
          <Button variant="default" leftSection={<Warehouse size={16} />} onClick={() => setCreatingPlace(true)}>
            Nouveau bâtiment
          </Button>
        )}
        <Button component={Link} to={`/f/${farm.id}/map/tools${location.search}`} variant="default" leftSection={<PencilRuler size={16} />}>
          Outils de dessin (essai)
        </Button>
        <SegmentedControl
          value={basemap}
          onChange={(v) => setBasemap(v as Basemap)}
          data={[
            { value: "ortho", label: "Photo aérienne" },
            { value: "plan", label: "Plan IGN" },
          ]}
        />
        </Group>
      </Group>
      <Grid>
        <Grid.Col span={{ base: 12, md: 8 }} style={{ height: "68vh" }}>
          {layers && (
            <MapBoundary>
              <ParcelMap
                parcels={layers.parcels}
                places={layers.places}
                track={trackLayer}
                basemap={basemap}
                home={mapPrefs.home}
                onSelect={(p) => {
                  setSelected(p);
                  setPlaceId(null);
                }}
                onPlaceSelect={(id) => {
                  setPlaceId(id);
                  setSelected(null);
                }}
                satellite={satellite}
                fillOpacity={satellite ? 0 : sat === "parcels" || vineColors ? 0.75 : 0.4}
                landscape={showLandscape ? landscape.data : undefined}
              />
            </MapBoundary>
          )}
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 4 }}>
          <Stack>
            <Paper p="md">
              <Title order={4} mb="xs">
                Légende
              </Title>
              <Group gap="xs">
                {Object.entries(NATURE_LABELS).map(([k, label]) => (
                  <Badge key={k} variant="dot" color={NATURE_COLORS[k]}>
                    {label}
                  </Badge>
                ))}
              </Group>
              <Text size="sm" c="dimmed" mt="xs">
                {s.landParcels.length} parcelles · {area(s.landParcels.reduce((a, p) => a + p.version.areaM2, 0))}
              </Text>
              {!!landscape.data?.features.length && (
                <Stack gap={4} mt="sm">
                  <Switch
                    size="xs"
                    checked={showLandscape}
                    onChange={(e) => setShowLandscape(e.currentTarget.checked)}
                    label={`Éléments déclarés à la PAC (${landscape.data.features.length})`}
                  />
                  {showLandscape && (
                    <Group gap="xs">
                      <Badge variant="dot" color="#3E7D3A">
                        Haies, arbres, bosquets
                      </Badge>
                      <Badge variant="dot" color="#2B7BB9">
                        Mares, fossés
                      </Badge>
                      <Badge variant="dot" color="#7A746B">
                        Murs, autres
                      </Badge>
                    </Group>
                  )}
                </Stack>
              )}
            </Paper>
            {!!vine.data?.length && (
              <Paper p="md" aria-label="Couches vigne">
                <Title order={4} mb="xs">
                  Vigne
                </Title>
                <SegmentedControl
                  size="xs"
                  value={vineMode}
                  onChange={(v) => setVineMode(v as VineLayerMode | "none")}
                  data={[{ value: "none", label: "Cultures" }, ...(Object.keys(VINE_LAYER_LABELS) as VineLayerMode[]).map((k) => ({ value: k, label: VINE_LAYER_LABELS[k] }))]}
                />
                {vineColors && (
                  <Stack gap={4} mt="xs" aria-label="Légende vigne">
                    {vineColors.legend.map((l) => (
                      <Group key={l.label} gap={6} wrap="nowrap">
                        <span style={{ width: 12, height: 12, borderRadius: 2, background: l.color, display: "inline-block", flex: "none" }} />
                        <Text size="xs" lineClamp={1}>
                          {l.label}
                        </Text>
                        <Text size="xs" c="dimmed" className="lv-num" ml="auto">
                          {area(l.areaM2)}
                        </Text>
                      </Group>
                    ))}
                  </Stack>
                )}
              </Paper>
            )}
            <SatelliteControl farmId={farm.id} enabled={rsEnabled} data={rs.data} layer={sat} onChange={setSat} index={idx} onIndexChange={setIdx} />
            <Select
              aria-label="Chercher une parcelle"
              placeholder="Chercher une parcelle, une culture, un cépage, un bâtiment…"
              searchable
              clearable
              data={[
                ...(layers?.parcels.features ?? []).map((f) => ({ value: String(f.properties!.id), label: String(f.properties!.name) })),
                ...s.places.map((p) => ({ value: `place:${p.id}`, label: `${p.name} (${PLACE_KIND_LABELS[p.version.kind].toLowerCase()})` })),
              ]}
              filter={parcelOptionsFilter(parcelIndex)}
              value={placeId ? `place:${placeId}` : selected ? String(selected.id) : null}
              onChange={(id) => {
                if (id?.startsWith("place:")) {
                  setPlaceId(id.slice(6));
                  setSelected(null);
                  return;
                }
                setPlaceId(null);
                setSelected((layers?.parcels.features.find((f) => String(f.properties!.id) === id)?.properties as Record<string, unknown> | undefined) ?? null);
              }}
            />
            {placeId && s.places.find((p) => p.id === placeId) && (
              <PlacePanel place={s.places.find((p) => p.id === placeId)!} places={s.places} at={at} onClose={() => setPlaceId(null)} />
            )}
            {selected && (
              <Paper p="md">
                <Title order={4}>{String(selected.name)}</Title>
                <Text>{area(Number(selected.areaM2))}</Text>
                <Text c="dimmed">{NATURE_LABELS[String(selected.nature)] ?? "Sans production cette campagne"}</Text>
                {typeof selected.variety === "string" && selected.variety !== "null" && <Badge color="lichen">{selected.variety}</Badge>}
                {vineOf.get(String(selected.id)) && (
                  <Text size="sm" c="dimmed">
                    {vineOf.get(String(selected.id))!.meanAgeYears !== null ? `Vigne de ${Math.round(vineOf.get(String(selected.id))!.meanAgeYears!)} ans en moyenne` : "Âge inconnu"}
                    {vineOf.get(String(selected.id))!.dominantProduct ? ` · ${vineOf.get(String(selected.id))!.dominantProduct!.replace(/^Vin destiné à l'élaboration (de |d')/i, "")}` : ""}
                  </Text>
                )}
                {rsEnabled && <ParcelIndex item={selectedIndex} index={index} />}
                <ParcelDelays farmId={farm.id} parcelId={String(selected.id)} at={at} />
                <Group gap="xs">
                  <Button component={Link} to={`/f/${farm.id}/land-parcels/${String(selected.id)}${location.search}`} variant="light" size="xs" w="fit-content">
                    Fiche de la parcelle
                  </Button>
                  {farm.role === "owner" && (
                    <Button variant="default" size="xs" leftSection={<Pencil size={12} />} onClick={() => setRenaming(true)}>
                      Renommer
                    </Button>
                  )}
                </Group>
                {farm.role === "owner" && (
                  <RenameParcelDialog
                    parcelId={String(selected.id)}
                    name={String(selected.name)}
                    opened={renaming}
                    onClose={() => {
                      setRenaming(false);
                      setSelected(null);
                    }}
                  />
                )}
              </Paper>
            )}
            <Paper p="md">
              <Title order={4} mb="xs">
                Trace GPS du {formatDate(at)}
              </Title>
              <Group align="flex-end" wrap="nowrap">
                <Select
                  label="Matériel"
                  placeholder="Choisir"
                  data={s.equipments.map((e) => ({ value: e.id, label: e.name }))}
                  value={equipment}
                  onChange={(v) => {
                    setEquipment(v);
                    setShowTrack(false);
                  }}
                  searchable
                  style={{ flex: 1 }}
                />
                <Button disabled={!equipment} onClick={() => setShowTrack(true)} loading={track.isFetching}>
                  Afficher
                </Button>
              </Group>
              {showTrack && track.data && track.data.samples.length === 0 && (
                <Text c="dimmed" size="sm" mt="sm">
                  Aucune position ce jour-là.
                </Text>
              )}
              {showTrack && track.data && track.data.samples.length > 0 && (
                <Text size="sm" mt="sm">
                  {track.data.rawCount} positions ({track.data.samples.length} après simplification).{" "}
                  <Text span c="#E85D04" fw={600}>
                    Travail
                  </Text>{" "}
                  / <Text span c="ardoise">transport</Text>.
                </Text>
              )}
              {showTrack && coverage.data && coverage.data.byParcel.length > 0 && (
                <Table mt="sm" fz="sm">
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Parcelle</Table.Th>
                      <Table.Th ta="right">Travaillé</Table.Th>
                      <Table.Th ta="right">Durée</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {coverage.data.byParcel.map((p) => (
                      <Table.Tr key={p.landParcelId}>
                        <Table.Td>{p.parcelName}</Table.Td>
                        <Table.Td ta="right" className="lv-num">
                          {area(p.areaM2)}
                        </Table.Td>
                        <Table.Td ta="right" className="lv-num">
                          {Math.round(p.durationS / 60)} min
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              )}
            </Paper>
          </Stack>
        </Grid.Col>
      </Grid>
      {creatingPlace && <PlaceCreateModal onCreated={(p) => setPlaceId(p.id)} onClose={() => setCreatingPlace(false)} />}
    </Stack>
  );
}
