import { Anchor, Paper, Stack, Text, Title } from "@mantine/core";
import type { DemoInfo } from "../../app/demo";

/** Carte de la page Imports sur la ferme de démonstration : d'où viennent les données, quand elles reviennent. */
export function DemoCard({ demo }: { demo: DemoInfo }) {
  const loaded = new Date(demo.loadedAt).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" });
  return (
    <Paper p="md" withBorder>
      <Stack gap="xs">
        <Title order={2}>Ferme de démonstration</Title>
        <Text>
          Les données du GAEC JOULIN viennent du jeu de démonstration{" "}
          <Anchor href={demo.source} target="_blank" rel="noreferrer">
            ekylibre/demo-data
          </Anchor>{" "}
          (version {demo.version}, chargée le {loaded}). Elles sont remises à zéro chaque nuit : vos essais disparaissent au
          prochain chargement.
        </Text>
        <Text size="sm" c="dimmed">
          Dates avancées au {demo.today.split("-").reverse().join("/")} ; ce qui suit ce jour est prévu. Données sous licence{" "}
          <Anchor href="https://creativecommons.org/licenses/by-sa/4.0/deed.fr" target="_blank" rel="noreferrer">
            CC BY-SA 4.0
          </Anchor>
          .
        </Text>
      </Stack>
    </Paper>
  );
}
