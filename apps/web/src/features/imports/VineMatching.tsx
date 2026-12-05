import { useMemo, useState } from "react";
import { Accordion, Alert, Badge, Checkbox, Group, List, Paper, SegmentedControl, Select, SimpleGrid, Stack, Table, Text, TextInput, Title } from "@mantine/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ImportDecisions, ImportRunView, VineMapView, VineReconciliation } from "@fourmy/contracts";
import { api, ApiError, farmPath } from "../../app/api";
import { MapBoundary } from "../../components/MapBoundary";
import { VineMatchMap, VINE_STATUS_COLORS } from "./VineMatchMap";

type VineParcel = VineReconciliation["parcels"][number];
type VineDecisions = NonNullable<ImportDecisions["vine"]>;

const fmt = (n: number, digits = 0) => n.toLocaleString("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const ha = (m2: number) => `${fmt(m2 / 10_000, 2)} ha`;

const STATUS: Record<VineParcel["status"], string> = { sure: "sûre", ambiguous: "à vérifier", orphan: "à créer", unknown: "inconnue du cadastre" };

/** Valeur du choix de rattachement : « attach:<id> », « create », « group:<nom> », « detach ». */
function choiceOf(p: VineParcel, sameName: number): string {
  if (p.action === "attach" && p.landParcelId) return `attach:${p.landParcelId}`;
  if (p.action === "create") return sameName > 1 ? `group:${p.name}` : "create";
  return "detach";
}

/**
 * Rattachement des parcelles cadastrales d'un CVI aux parcelles de la ferme
 * (lot VI5, US-V1 et US-V8) : carte, parcelles à vérifier, choix de la
 * parcelle (candidate, autre, à créer, regroupée avec une autre, sans
 * parcelle), dates d'arrachage des plantations disparues, activités. Chaque
 * choix est enregistré dans les décisions de l'import et l'aperçu recalculé.
 * Utilisé par l'assistant (étape « Vigne ») et par la page Imports.
 */
export function VineMatching({
  farmId,
  run,
  editable = true,
  compact = false,
  onChange,
}: {
  farmId: string;
  run: ImportRunView;
  editable?: boolean;
  /** Chiffres seulement (aperçu de l'assistant). */
  compact?: boolean;
  onChange?: (run: ImportRunView) => void;
}) {
  const client = useQueryClient();
  const vine = run.preview?.reconciliation?.vine;
  const [filter, setFilter] = useState<"check" | "all">("check");
  const [selected, setSelected] = useState<string | null>(null);
  const map = useQuery({
    queryKey: ["vine-map", farmId, run.id],
    queryFn: () => api.get<VineMapView>(farmPath(farmId, `/imports/${run.id}/vine-map`)),
    enabled: !compact && !!vine,
    staleTime: 60_000,
  });
  const save = useMutation({
    mutationFn: (decisions: ImportDecisions) => api.put<ImportRunView>(farmPath(farmId, `/imports/${run.id}/decisions`), decisions),
    onSuccess: (next) => {
      void client.invalidateQueries({ queryKey: ["file-imports", farmId] });
      void client.invalidateQueries({ queryKey: ["vine-map", farmId, run.id] });
      onChange?.(next);
    },
  });
  const decideVine = (patch: (v: VineDecisions) => VineDecisions) => save.mutate({ ...run.decisions, vine: patch(run.decisions.vine ?? {}) });
  const setParcel = (idu: string, value: VineDecisions["parcels"] extends Record<string, infer D> | undefined ? D : never) =>
    decideVine((v) => ({ ...v, parcels: { ...v.parcels, [idu]: value } }));

  const nameCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of vine?.parcels ?? []) if (p.action === "create" && p.name) m.set(p.name.toLowerCase(), (m.get(p.name.toLowerCase()) ?? 0) + 1);
    return m;
  }, [vine]);
  if (!vine) return null;

  const blockingCvi = run.preview!.warnings.some((w) => w.level === "blocking" && w.ref === "cvi");
  const toCheck = vine.parcels.filter((p) => p.status !== "sure");
  const shown = filter === "all" ? vine.parcels : vine.parcels.filter((p) => p.status !== "sure" || p.idu === selected);
  const createdNames = [...new Set(vine.parcels.filter((p) => p.action === "create" && p.name).map((p) => p.name!))];
  const farmParcels = map.data?.parcels.map((f) => f.properties) ?? [];
  const actions = { attach: 0, create: 0, detach: 0 };
  for (const p of vine.parcels) actions[p.action]++;
  const created = new Set(vine.parcels.filter((p) => p.action === "create").map((p) => p.name!.toLowerCase())).size;

  const stats = (
    <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="xs">
      <Paper withBorder p="xs">
        <Text size="xs" c="dimmed">
          Plantations
        </Text>
        <Text fw={600} className="lv-num">
          {fmt(vine.plantings.create + vine.plantings.update + vine.plantings.unchanged)}
        </Text>
        <Text size="xs" c="dimmed">
          {fmt(vine.plantings.create)} nouvelles, {fmt(vine.plantings.update)} modifiées, {fmt(vine.plantings.unchanged)} inchangées
        </Text>
      </Paper>
      <Paper withBorder p="xs">
        <Text size="xs" c="dimmed">
          Surface plantée
        </Text>
        <Text fw={600} className="lv-num">
          {fmt(run.preview!.counts.vineAreaHa, 2)} ha
        </Text>
      </Paper>
      <Paper withBorder p="xs">
        <Text size="xs" c="dimmed">
          Parcelles cadastrales
        </Text>
        <Text fw={600} className="lv-num">
          {fmt(vine.parcels.length)}
        </Text>
        <Text size="xs" c="dimmed">
          {fmt(vine.counts.sure)} sûres, {fmt(toCheck.length)} à vérifier
        </Text>
      </Paper>
      <Paper withBorder p="xs">
        <Text size="xs" c="dimmed">
          Parcelles de la ferme
        </Text>
        <Text fw={600} className="lv-num">
          {fmt(actions.attach)}
        </Text>
        <Text size="xs" c="dimmed">
          rattachements, {fmt(created)} à créer{actions.detach ? `, ${fmt(actions.detach)} sans parcelle` : ""}
        </Text>
      </Paper>
    </SimpleGrid>
  );
  if (compact) return <Stack aria-label="Vigne (CVI)">{stats}</Stack>;

  const choiceData = (p: VineParcel) => {
    const candidates = new Set(p.candidates.map((c) => c.landParcelId));
    const groups = [
      { group: "Parcelles qui la recouvrent", items: p.candidates.map((c) => ({ value: `attach:${c.landParcelId}`, label: `${c.name} (${fmt(c.coverage * 100)} %)` })) },
      {
        group: "Autres parcelles de la ferme",
        items: farmParcels.filter((f) => !candidates.has(f.id)).map((f) => ({ value: `attach:${f.id}`, label: f.name })),
      },
      {
        group: "Nouvelle parcelle",
        items:
          p.status === "unknown"
            ? []
            : [
                { value: "create", label: "Créer une parcelle (forme cadastrale)" },
                ...createdNames.filter((n) => n !== p.name || (nameCount.get(n.toLowerCase()) ?? 0) > 1).map((n) => ({ value: `group:${n}`, label: `Regrouper dans « ${n} »` })),
              ],
      },
      { group: "Sans parcelle", items: [{ value: "detach", label: "Plantations sans parcelle" }] },
    ];
    // Parcelle rattachée hors de la liste chargée (carte pas encore là) : gardée.
    if (p.action === "attach" && p.landParcelId && !candidates.has(p.landParcelId) && !farmParcels.some((f) => f.id === p.landParcelId)) {
      groups[1]!.items.unshift({ value: `attach:${p.landParcelId}`, label: p.name ?? "Parcelle de la ferme" });
    }
    return groups.filter((g) => g.items.length);
  };
  const choose = (p: VineParcel, value: string | null) => {
    if (!value) return;
    if (value.startsWith("attach:")) setParcel(p.idu, { action: "attach", landParcelId: value.slice(7) });
    else if (value.startsWith("group:")) {
      // Le nom des parcelles du groupe est figé aussi : sans décision, le serveur leur en proposerait un autre.
      const name = value.slice(6);
      const members = vine.parcels.filter((q) => q.action === "create" && q.name === name).map((q) => q.idu);
      decideVine((v) => ({ ...v, parcels: { ...v.parcels, ...Object.fromEntries([...members, p.idu].map((idu) => [idu, { action: "create" as const, name }])) } }));
    }
    // Sans nom : le serveur propose le lieu-dit, en évitant les noms déjà pris.
    else if (value === "create") setParcel(p.idu, { action: "create" });
    else setParcel(p.idu, { action: "detach" });
  };

  return (
    <Stack aria-label="Vigne (CVI)">
      {stats}
      {blockingCvi && editable && (
        <Checkbox
          label="Ce CVI est bien celui de ma ferme"
          checked={!!run.decisions.confirmCvi}
          onChange={(e) => save.mutate({ ...run.decisions, confirmCvi: e.currentTarget.checked })}
          disabled={save.isPending}
        />
      )}

      <MapBoundary>
        {map.data ? (
          <VineMatchMap data={map.data} selected={selected} onSelect={(idu) => setSelected(idu)} />
        ) : (
          map.error && (
            <Alert color="paille">Carte indisponible : {map.error instanceof ApiError ? (map.error.detail ?? map.error.title) : String(map.error)}</Alert>
          )
        )}
      </MapBoundary>
      <Group gap="md" aria-label="Légende">
        {(["sure", "ambiguous", "orphan"] as const).map((s) => (
          <Group key={s} gap={6}>
            <span style={{ width: 12, height: 12, background: VINE_STATUS_COLORS[s], display: "inline-block", borderRadius: 2 }} />
            <Text size="xs">{STATUS[s]}</Text>
          </Group>
        ))}
        <Text size="xs" c="dimmed">
          Pointillés blancs : vos parcelles
        </Text>
      </Group>

      <Group justify="space-between">
        <Title order={4}>Parcelles cadastrales</Title>
        <SegmentedControl
          size="xs"
          value={filter}
          onChange={(v) => setFilter(v as "check" | "all")}
          data={[
            { value: "check", label: `À vérifier (${toCheck.length})` },
            { value: "all", label: `Toutes (${vine.parcels.length})` },
          ]}
        />
      </Group>
      {shown.length === 0 ? (
        <Text size="sm" c="dimmed">
          Toutes les parcelles cadastrales sont rattachées sans doute possible.
        </Text>
      ) : (
        <Table fz="sm" aria-label="Rattachement des parcelles cadastrales" highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Parcelle cadastrale</Table.Th>
              <Table.Th ta="right">Plantée</Table.Th>
              <Table.Th>Statut</Table.Th>
              <Table.Th>Parcelle de la ferme</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {shown.map((p) => (
              <Table.Tr key={p.idu} bg={p.idu === selected ? "var(--mantine-color-paille-light)" : undefined} onClick={() => setSelected(p.idu)}>
                <Table.Td>
                  <Text size="sm">{p.label}</Text>
                  {p.locality && (
                    <Text size="xs" c="dimmed">
                      {p.locality}
                    </Text>
                  )}
                </Table.Td>
                <Table.Td ta="right" className="lv-num">
                  {ha(p.areas.cviM2)}
                  <Text size="xs" c="dimmed">
                    {p.plantings} plantation{p.plantings > 1 ? "s" : ""}
                  </Text>
                </Table.Td>
                <Table.Td>
                  <Badge size="sm" variant="light" color={p.status === "sure" ? "lichen" : p.status === "unknown" ? "brique" : "paille"}>
                    {STATUS[p.status]}
                  </Badge>
                </Table.Td>
                <Table.Td miw={260}>
                  {editable ? (
                    <Stack gap={4}>
                      <Select
                        size="xs"
                        aria-label={`Rattachement de ${p.label}`}
                        data={choiceData(p)}
                        value={choiceOf(p, nameCount.get(p.name?.toLowerCase() ?? "") ?? 0)}
                        onChange={(v) => choose(p, v)}
                        allowDeselect={false}
                        searchable
                        disabled={save.isPending}
                      />
                      {p.action === "create" && (nameCount.get(p.name!.toLowerCase()) ?? 0) === 1 && (
                        <TextInput
                          key={p.name}
                          size="xs"
                          aria-label={`Nom de la parcelle à créer pour ${p.label}`}
                          defaultValue={p.name ?? ""}
                          onBlur={(e) => {
                            const name = e.currentTarget.value.trim();
                            if (name && name !== p.name) setParcel(p.idu, { action: "create", name });
                          }}
                        />
                      )}
                    </Stack>
                  ) : (
                    <Text size="sm">{p.action === "detach" ? "Sans parcelle" : `${p.action === "create" ? "Nouvelle : " : ""}${p.name}`}</Text>
                  )}
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}

      {vine.plantings.missing.length > 0 && (
        <Paper withBorder p="sm">
          <Title order={5} mb={4}>
            Plantations absentes de ce CVI
          </Title>
          <Text size="sm" c="dimmed" mb="xs">
            Elles restent en place tant que vous ne donnez pas leur date d'arrachage.
          </Text>
          <Table fz="sm" aria-label="Plantations absentes du CVI">
            <Table.Tbody>
              {vine.plantings.missing.map((m) => (
                <Table.Tr key={m.key}>
                  <Table.Td>{m.label}</Table.Td>
                  <Table.Td ta="right" className="lv-num">
                    {ha(m.areaM2)}
                  </Table.Td>
                  <Table.Td w={180}>
                    <TextInput
                      size="xs"
                      type="date"
                      aria-label={`Date d'arrachage de ${m.label}`}
                      defaultValue={m.grubOn ?? ""}
                      disabled={!editable}
                      onBlur={(e) => {
                        const on = e.currentTarget.value;
                        if (on === (m.grubOn ?? "")) return;
                        decideVine((v) => {
                          const grub = { ...v.grub };
                          if (on) grub[m.key] = on;
                          else delete grub[m.key];
                          return { ...v, grub };
                        });
                      }}
                    />
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Paper>
      )}

      {vine.activities.length > 0 && (
        <Paper withBorder p="sm">
          <Title order={5} mb="xs">
            Activités viticoles (campagne {vine.campaign})
          </Title>
          <Stack gap={6}>
            {vine.activities.map((a) =>
              a.action === "create" && editable ? (
                <Group key={a.group} gap="xs">
                  <TextInput
                    size="xs"
                    w={260}
                    aria-label={`Nom de l'activité ${a.name}`}
                    defaultValue={a.name}
                    onBlur={(e) => {
                      const name = e.currentTarget.value.trim();
                      if (name && name !== a.name) decideVine((v) => ({ ...v, activities: { ...v.activities, [a.group]: { name } } }));
                    }}
                  />
                  <Text size="sm" c="dimmed">
                    nouvelle activité, {a.productions} culture{a.productions > 1 ? "s" : ""}
                  </Text>
                </Group>
              ) : (
                <Text key={a.group} size="sm">
                  {a.name}
                  {a.action === "link" ? " (activité existante)" : ""} : {a.productions} culture{a.productions > 1 ? "s" : ""} de vigne ajoutée
                  {a.productions > 1 ? "s" : ""}
                </Text>
              ),
            )}
          </Stack>
        </Paper>
      )}

      {(vine.vineWithoutCvi.length > 0 || vine.landParcels.some((l) => l.gapPct > 10)) && (
        <Accordion variant="contained">
          {vine.vineWithoutCvi.length > 0 && (
            <Accordion.Item value="without">
              <Accordion.Control>Parcelles en vigne sans plantation de ce CVI ({vine.vineWithoutCvi.length})</Accordion.Control>
              <Accordion.Panel>
                <List size="sm">
                  {vine.vineWithoutCvi.map((w) => (
                    <List.Item key={w.landParcelId}>
                      {w.name} ({ha(w.areaM2)})
                    </List.Item>
                  ))}
                </List>
              </Accordion.Panel>
            </Accordion.Item>
          )}
          {vine.landParcels.some((l) => l.gapPct > 10) && (
            <Accordion.Item value="gaps">
              <Accordion.Control>Surface plantée et surface de la parcelle : écarts de plus de 10 %</Accordion.Control>
              <Accordion.Panel>
                <List size="sm">
                  {vine.landParcels
                    .filter((l) => l.gapPct > 10)
                    .map((l) => (
                      <List.Item key={l.landParcelId}>
                        {l.name} : {ha(l.cviM2)} plantés pour {ha(l.parcelM2)}
                      </List.Item>
                    ))}
                </List>
              </Accordion.Panel>
            </Accordion.Item>
          )}
        </Accordion>
      )}
      {save.error && <Alert color="brique">{save.error instanceof ApiError ? (save.error.detail ?? save.error.title) : String(save.error)}</Alert>}
    </Stack>
  );
}
