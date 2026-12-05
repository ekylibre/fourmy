import { useState } from "react";
import { Alert, Button, Group, Modal, Stack, Text } from "@mantine/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, farmPath } from "../app/api";
import { useFarm } from "../app/farm";

/** Données de la ferme (C-12) : vide, jeu d'exemple ou réelles (apps/api : GET /farm/data). */
type FarmData = { dataMode: "empty" | "sample" | "real" };

/**
 * Bandeau d'une ferme qui porte le jeu d'exemple (GAEC JOULIN), chargé par billing en recette.
 * Exemple et réel ne se mélangent pas (C-13) : les imports sont refusés tant que le titulaire n'a
 * pas choisi « Repartir à vide pour mes données », qui efface le jeu et passe la ferme en réel.
 */
export function SampleDataBanner() {
  const farm = useFarm();
  const client = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const data = useQuery({
    queryKey: ["farm", farm.id, "data"],
    queryFn: () => api.get<FarmData>(farmPath(farm.id, "/farm/data")),
    staleTime: 5 * 60_000,
  }).data;
  if (data?.dataMode !== "sample") return null;
  const owner = farm.role === "owner";

  const reset = async () => {
    setPending(true);
    setError(null);
    try {
      await api.post(farmPath(farm.id, "/farm/data/reset"), {});
      setConfirm(false);
      // Toutes les données de la ferme ont changé.
      await client.invalidateQueries();
    } catch (e) {
      setError(e instanceof ApiError ? (e.detail ?? e.title) : "Impossible de repartir à vide.");
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <Alert color="lichen" title="Données d'exemple" role="status" mb="md">
        <Stack gap="xs">
          <Text size="sm">
            Cette ferme contient le jeu d'exemple du GAEC JOULIN, pour découvrir Fourmy. Vos propres données ne s'y mélangent pas :
            {owner ? " repartez à vide pour les saisir ou les importer." : " le responsable de la ferme peut la remettre à vide."}
          </Text>
          {owner && (
            <Group>
              <Button size="xs" variant="light" color="brique" onClick={() => setConfirm(true)}>
                Repartir à vide pour mes données
              </Button>
            </Group>
          )}
        </Stack>
      </Alert>
      <Modal opened={confirm} onClose={() => setConfirm(false)} title="Repartir à vide ?">
        <Stack>
          <Text size="sm">
            Le jeu d'exemple (parcelles, interventions, matériels, stocks…) sera effacé de cette ferme. Les membres et les accès
            restent. Ensuite, la ferme accueille vos données réelles ; le jeu d'exemple n'y reviendra plus.
          </Text>
          {error && <Alert color="brique">{error}</Alert>}
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setConfirm(false)}>
              Annuler
            </Button>
            <Button color="brique" loading={pending} onClick={reset}>
              Effacer le jeu d'exemple
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
