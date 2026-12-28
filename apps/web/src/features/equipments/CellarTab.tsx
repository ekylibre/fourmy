import { Link } from "react-router";
import { Anchor, Paper, Stack, Text, Title } from "@mantine/core";
import type { EquipmentSheet } from "@fourmy/contracts";
import { distillationVintageOf } from "@fourmy/domain";
import { useAt } from "../../app/at";
import { useFarm } from "../../app/farm";
import { formatDate } from "../../app/labels";
import { ErrorAlert, Loading } from "../../components/states";
import { useDistillationCampaign } from "../cellar/spirits";
import { useVineStatus } from "../vine/queries";
import { CellarPanel } from "./CellarPanel";

/**
 * Onglet Chai de la fiche matériel (#232) : le réglage de chai (alambic,
 * pressoir, pompe) et, pour un alambic, ses chauffes de la campagne en cours.
 * Il s'affiche si le matériel a déjà un rôle de chai, ou si la ferme a de la
 * vigne cette année ; « loading » tant que les activités ne sont pas lues.
 */
export function useCellarTab(farmId: string, sheet: EquipmentSheet): "visible" | "hidden" | "loading" {
  const vine = useVineStatus(farmId, new Date().getFullYear());
  if (sheet.cellar) return "visible";
  if (vine.loading) return "loading";
  return vine.hasVine ? "visible" : "hidden";
}

export function CellarTab({ sheet }: { sheet: EquipmentSheet }) {
  return (
    <Stack>
      <CellarPanel sheet={sheet} />
      {sheet.cellar?.still && <StillActivity sheet={sheet} />}
    </Stack>
  );
}

const fr = (x: number) => x.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/**
 * Chauffes de l'alambic sur la campagne de la date de travail. Les totaux
 * sont ceux de sa ligne « Par alambic » de la page Distillation ; le détail
 * se compte sur les chauffes regroupées de la même façon (premier alambic).
 */
function StillActivity({ sheet }: { sheet: EquipmentSheet }) {
  const farm = useFarm();
  const { day } = useAt();
  const campaign = distillationVintageOf(day);
  const q = useDistillationCampaign(farm.id, campaign);
  const link = (
    <Anchor component={Link} to={`/f/${farm.id}/cellar/distillation?campaign=${campaign}`} size="sm">
      Voir la campagne
    </Anchor>
  );
  let body;
  if (q.isLoading) body = <Loading />;
  else if (q.error) body = <ErrorAlert error={q.error} />;
  else {
    const c = q.data!;
    const row = c.byStill.find((s) => s.stillId === sheet.id);
    const mine = c.heatings.filter((h) => h.stillIds[0] === sheet.id);
    const first = mine.filter((h) => h.procedure === "first_heating").length;
    const second = mine.filter((h) => h.procedure === "second_heating").length;
    const last = mine.reduce<string | null>((m, h) => (m === null || h.at > m ? h.at : m), null);
    body = (
      <Stack gap={4}>
        {row ? (
          <>
            <Text size="sm">
              {plural(row.heatings, "chauffe", "chauffes")} : {plural(first, "première", "premières")}, {plural(second, "bonne", "bonnes")}.
            </Text>
            <Text size="sm" className="lv-num">
              Charge {fr(row.chargeL)} l, alcool pur sorti {fr(row.outputPureAlcoholL)} l.
            </Text>
            {last && <Text size="sm">Dernière chauffe le {formatDate(last)}.</Text>}
          </>
        ) : (
          <Text size="sm" c="dimmed">
            Aucune chauffe sur la campagne {campaign}.
          </Text>
        )}
        {c.deadline && <Text size="sm">Distillation à terminer le {formatDate(c.deadline)}.</Text>}
        {link}
      </Stack>
    );
  }
  return (
    <Paper withBorder p="md" aria-label="Activité de l'alambic">
      <Title order={4} mb="xs">
        Campagne {campaign}
      </Title>
      {body}
    </Paper>
  );
}
