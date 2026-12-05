import { Link, useSearchParams } from "react-router";
import { Anchor, Button, Group, Text } from "@mantine/core";
import { vineCampaignOf } from "@fourmy/domain";
import { useFarm } from "../../app/farm";
import { ErrorAlert, Loading } from "../../components/states";
import { PrintHeader } from "../../components/PrintHeader";
import { useHarvestReceptions } from "./harvest";
import { ReceptionTable } from "./HarvestPage";

/**
 * Registre de réception imprimable (lot VI9b) : les tickets d'une campagne
 * viticole, avec l'en-tête de la ferme, en A4 paysage. « Imprimer », puis
 * « Enregistrer en PDF ».
 */
export function HarvestPrintPage() {
  const farm = useFarm();
  const [params] = useSearchParams();
  const campaign = Number(
    params.get("campaign") ?? vineCampaignOf(new Date().toISOString()),
  );
  const q = useHarvestReceptions(farm.id, campaign);
  const rows = q.data ?? [];
  const mass = rows.reduce((s, r) => s + (r.massKg ?? 0), 0);
  const volume = rows.reduce((s, r) => s + (r.volumeHl ?? 0), 0);
  return (
    <div className="print-page print-landscape">
      <Group justify="space-between" className="no-print" mb="md">
        <Anchor component={Link} to={`/f/${farm.id}/vine/harvest`}>
          ← Vendanges
        </Anchor>
        <Button onClick={() => window.print()}>
          Imprimer ou enregistrer en PDF
        </Button>
      </Group>
      <PrintHeader
        title="Registre de réception de vendange"
        detail={
          <>
            {" "}
            · Campagne viticole {campaign} (1er novembre {campaign - 1} au 31
            octobre {campaign})
          </>
        }
      />
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorAlert error={q.error} />
      ) : (
        <>
          <Text size="sm" mb="xs">
            {rows.length} ticket(s) ·{" "}
            {mass.toLocaleString("fr-FR", { maximumFractionDigits: 0 })} kg ·{" "}
            {volume.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} hl. «
            (estimé) » : grandeur calculée par le taux kg/hl.
          </Text>
          <ReceptionTable farmId={farm.id} rows={rows} print />
        </>
      )}
    </div>
  );
}
