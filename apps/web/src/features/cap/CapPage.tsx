import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router";
import { Alert, Badge, Button, Grid, Group, SegmentedControl, Stack, Tabs, Text, Title } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { ChevronLeft, ChevronRight, RefreshCw, Sprout } from "lucide-react";
import type { Polygon } from "geojson";
import type { CapFixRequest, ControlFinding } from "@fourmy/contracts";
import { useFarm } from "../../app/farm";
import { ErrorAlert, Loading } from "../../components/states";
import { MapBoundary } from "../../components/MapBoundary";
import { useCropPlan } from "../crop-plan/queries";
import { CapAlerts } from "./CapAlerts";
import { CapFilingDiffList } from "./CapFilingDiff";
import { CapMap, type CapPick } from "./CapMap";
import { CapSheet } from "./CapSheet";
import { CapSummaryPanel } from "./CapSummaryPanel";
import { capWriteError, useCapChecks, useCapDeclaration, useCapPrepare, useCapWrite, type CapStatus, type CapWrite } from "./queries";

/**
 * Déclaration PAC d'une campagne (lot PA6, conception §9.2) : brouillon
 * préparé depuis l'assolement ou déclaration déposée ; carte et fiche,
 * alertes aux codes telepac avec corrections, récapitulatif et exports.
 * Lecture pour les membres ; écriture du brouillon par le responsable.
 */
export function CapPage() {
  const farm = useFarm();
  const year = Number(useParams().year);
  const [params, setParams] = useSearchParams();
  const owner = farm.role === "owner";
  const draft = useCapDeclaration(farm.id, year, "draft");
  const filed = useCapDeclaration(farm.id, year, "filed");
  const archived = useCapDeclaration(farm.id, year, "archived");
  // Brouillon s'il existe, sinon la déposée ; `?status=` pour choisir (brouillon archivé au réimport, lot PA7).
  const asked = params.get("status");
  const status: CapStatus = asked === "filed" || asked === "draft" || asked === "archived" ? asked : draft.data ? "draft" : "filed";
  const current = status === "draft" ? draft : status === "archived" ? archived : filed;
  const declaration = current.data ?? null;
  const checks = useCapChecks(farm.id, year, status, !!declaration);
  const findings: ControlFinding[] = checks.data?.findings ?? [];
  const canEdit = owner && status === "draft";
  const write = useCapWrite(farm.id, year, declaration?.revision);
  const prepare = useCapPrepare(farm.id, year);
  const cropPlan = useCropPlan(farm.id, year);

  const [tab, setTab] = useState<string | null>("map");
  const [pick, setPick] = useState<CapPick | null>(null);
  const [focus, setFocus] = useState<{ bbox: [number, number, number, number]; at: number } | null>(null);
  const [editing, setEditing] = useState(false);
  const [shape, setShape] = useState<Polygon | null>(null);
  useEffect(() => {
    setEditing(false);
    setShape(null);
  }, [pick?.kind, pick?.id]);

  const run = (w: CapWrite, done?: string) =>
    write.mutate(w, {
      onSuccess: (r) => {
        setEditing(false);
        setShape(null);
        if (w.kind === "delete") setPick(null);
        notifications.show({
          color: r.blocking ? "paille" : "lichen",
          message: `${done ?? "Enregistré"} · ${r.blocking ? `${r.blocking} alerte(s) bloquante(s)` : "aucune alerte bloquante"}`,
        });
      },
      onError: (err) => notifications.show({ color: "brique", title: "Modification refusée", message: capWriteError(err) }),
    });
  const fix = (request: CapFixRequest) => run({ kind: "fix", body: request }, `Correction ${request.rule} appliquée`);

  // Assolement changé depuis la préparation : autre version, ou rouvert.
  const stale = useMemo(() => {
    const from = draft.data?.preparedFrom?.cropPlan;
    const plan = cropPlan.data;
    if (!from || !plan) return null;
    if (plan.currentVersion !== from.version) return `version ${from.version ?? "—"} à la préparation, ${plan.currentVersion ?? "—"} aujourd'hui`;
    if (plan.status !== from.status) return plan.status === "draft" ? "rouvert depuis la préparation" : null;
    return null;
  }, [draft.data, cropPlan.data]);

  const nav = (
    <Group gap="xs">
      <Button size="compact-sm" variant="subtle" component={Link} to={`/f/${farm.id}/pac/${year - 1}`} leftSection={<ChevronLeft size={14} />}>
        {year - 1}
      </Button>
      <Button size="compact-sm" variant="subtle" component={Link} to={`/f/${farm.id}/pac/${year + 1}`} rightSection={<ChevronRight size={14} />}>
        {year + 1}
      </Button>
    </Group>
  );

  if (!Number.isInteger(year) || year < 2000 || year > 2100) return <Alert color="brique">Campagne invalide.</Alert>;
  if (draft.isLoading || filed.isLoading || archived.isLoading) return <Loading />;
  if (current.error) return <ErrorAlert error={current.error} />;

  const versions = [
    ...(draft.data ? [{ value: "draft", label: "Brouillon" }] : []),
    ...(filed.data ? [{ value: "filed", label: "Déposée" }] : []),
    ...(archived.data ? [{ value: "archived", label: "Brouillon archivé" }] : []),
  ];

  const prepareButton = (mode: "create" | "update") => (
    <Button
      leftSection={mode === "create" ? <Sprout size={16} /> : <RefreshCw size={16} />}
      variant={mode === "create" ? "filled" : "light"}
      loading={prepare.isPending}
      onClick={() =>
        prepare.mutate(mode, {
          onSuccess: (r) => {
            setParams({ status: "draft" });
            notifications.show({
              color: "lichen",
              message:
                mode === "create"
                  ? `Brouillon ${year} préparé : ${r.report.islets} îlot(s), ${r.report.parcels} parcelle(s), ${r.report.toCheck} point(s) à vérifier.`
                  : `Brouillon recalculé : ${r.report.replaced} parcelle(s) tirée(s) de l'assolement.`,
            });
          },
          onError: (err) => notifications.show({ color: "brique", title: "Préparation impossible", message: err instanceof Error ? err.message : String(err) }),
        })
      }
    >
      {mode === "create" ? `Préparer la déclaration ${year}` : "Recalculer depuis l'assolement"}
    </Button>
  );

  return (
    <Stack gap="md">
      <Group justify="space-between">
        <Group gap="sm">
          <Title order={2}>Déclaration PAC {year}</Title>
          {declaration && (
            <Badge variant="light" color={status === "draft" ? "paille" : "lichen"}>
              {status === "draft" ? `brouillon · révision ${declaration.revision}` : status === "archived" ? "brouillon archivé" : "déposée"}
            </Badge>
          )}
        </Group>
        {nav}
      </Group>

      {versions.length > 1 && <SegmentedControl w="fit-content" value={status} onChange={(v) => setParams({ status: v })} data={versions} />}

      {status === "archived" && declaration?.archived && (
        <Alert color="ardoise" title="Brouillon archivé : écart avec la déclaration déposée">
          <Stack gap="xs">
            <Text size="sm">
              Archivé le {new Date(declaration.archived.at).toLocaleDateString("fr-FR")}, au réimport du dossier déposé ; en lecture seule.
            </Text>
            <CapFilingDiffList diff={declaration.archived.diff} />
          </Stack>
        </Alert>
      )}

      {stale && status === "draft" && (
        <Alert color="paille" title="Assolement modifié depuis la préparation">
          <Group justify="space-between">
            <Text size="sm">Assolement {year} : {stale}.</Text>
            {owner && prepareButton("update")}
          </Group>
        </Alert>
      )}

      {!declaration ? (
        <Alert color="ardoise" title={`Pas de déclaration ${year}`}>
          <Stack gap="xs" align="flex-start">
            <Text size="sm">
              Préparez le brouillon depuis l'assolement {year} et la déclaration déposée de l'an passé, ou importez le dossier telepac déposé
              (Ma ferme → Imports).
            </Text>
            {owner && prepareButton("create")}
          </Stack>
        </Alert>
      ) : (
        <>
          {status === "filed" && !draft.data && owner && <Group>{prepareButton("create")}</Group>}
          {status === "filed" && (
            <Text size="sm" c="dimmed">
              Déclaration déposée : en lecture seule.
            </Text>
          )}
          <Tabs value={tab} onChange={setTab} keepMounted={false}>
            <Tabs.List>
              <Tabs.Tab value="map">Carte</Tabs.Tab>
              <Tabs.Tab value="alerts">
                Alertes
                {checks.data && (
                  <Badge ml={6} size="sm" color={checks.data.blocking ? "brique" : "lichen"}>
                    {checks.data.blocking || findings.length}
                  </Badge>
                )}
              </Tabs.Tab>
              <Tabs.Tab value="summary">Ma déclaration</Tabs.Tab>
            </Tabs.List>
            <Tabs.Panel value="map" pt="sm">
              <Grid>
                <Grid.Col span={{ base: 12, md: pick ? 8 : 12 }}>
                  <MapBoundary>
                    <CapMap
                      declaration={declaration}
                      findings={findings}
                      selected={pick}
                      onPick={(p) => !editing && setPick(p)}
                      focus={focus}
                      editing={editing && pick ? pick : null}
                      onShape={setShape}
                      onError={(message) => notifications.show({ color: "brique", message })}
                    />
                  </MapBoundary>
                </Grid.Col>
                {pick && (
                  <Grid.Col span={{ base: 12, md: 4 }}>
                    <CapSheet
                      declaration={declaration}
                      pick={pick}
                      canEdit={canEdit}
                      busy={write.isPending}
                      editing={editing}
                      shape={shape}
                      onEdit={(on) => {
                        setEditing(on);
                        setShape(null);
                      }}
                      onWrite={(w) => run(w)}
                      onClose={() => setPick(null)}
                    />
                  </Grid.Col>
                )}
              </Grid>
            </Tabs.Panel>
            <Tabs.Panel value="alerts" pt="sm">
              {checks.isLoading ? (
                <Loading />
              ) : checks.error ? (
                <ErrorAlert error={checks.error} />
              ) : (
                <CapAlerts
                  findings={findings}
                  canEdit={canEdit}
                  busy={write.isPending}
                  onFocus={(bbox) => {
                    setFocus({ bbox, at: Date.now() });
                    setTab("map");
                  }}
                  onFix={fix}
                />
              )}
            </Tabs.Panel>
            <Tabs.Panel value="summary" pt="sm">
              <CapSummaryPanel farmId={farm.id} declaration={declaration} findings={findings} status={status} />
            </Tabs.Panel>
          </Tabs>
        </>
      )}
    </Stack>
  );
}

/** Campagne PAC à préparer : la suivante à partir du 15 septembre (télédéclaration au printemps). */
export function capCampaign(today: Date): number {
  const y = today.getFullYear();
  return today.getMonth() > 8 || (today.getMonth() === 8 && today.getDate() >= 15) ? y + 1 : y;
}

/** Menu Réglementaire → PAC : la campagne à préparer. */
export function CapIndexRedirect() {
  const farm = useFarm();
  return <Navigate to={`/f/${farm.id}/pac/${capCampaign(new Date())}`} replace />;
}
