import { useState } from "react";
import {
  ActionIcon,
  Alert,
  Button,
  Group,
  NumberInput,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import type { VineSettings } from "@fourmy/contracts";
import { api, ApiError, farmPath } from "../../app/api";
import { ErrorAlert, Loading } from "../../components/states";
import { invalidateVine, useVineSettings } from "./queries";

/**
 * Réglages vigne de « Ma ferme » (lot VI6) : taux kg/hl, règle d'entrée en
 * production des produits sans appellation connue, rendement maximal par
 * campagne. Le début de saison (1ᵉʳ novembre) est celui des activités
 * viticoles et se lit ici.
 */
export function VineSettingsTab({
  farmId,
  canEdit,
}: {
  farmId: string;
  canEdit: boolean;
}) {
  const settings = useVineSettings(farmId);
  if (settings.isLoading) return <Loading />;
  if (settings.error) return <ErrorAlert error={settings.error} />;
  return <Form farmId={farmId} canEdit={canEdit} initial={settings.data!} />;
}

function Form({
  farmId,
  canEdit,
  initial,
}: {
  farmId: string;
  canEdit: boolean;
  initial: VineSettings;
}) {
  const client = useQueryClient();
  const [s, setS] = useState(initial);
  const [year, setYear] = useState<number | "">(new Date().getFullYear());
  const save = useMutation({
    mutationFn: (body: VineSettings) =>
      api.put<VineSettings>(farmPath(farmId, "/farm/settings/vine"), body),
    onSuccess: (next) => {
      client.setQueryData(["vine-settings", farmId], next);
      invalidateVine(client);
      notifications.show({
        color: "lichen",
        message: "Réglages vigne enregistrés.",
      });
    },
  });
  const years = Object.keys(s.maxYield).sort().reverse();
  return (
    <Stack maw={640} aria-label="Réglages vigne">
      <Title order={3}>Vendange</Title>
      <NumberInput
        label="Taux de conversion (kg de raisin pour 1 hl)"
        description="Pour passer d'une vendange pesée à un volume, ou l'inverse. Vide : à saisir à chaque réception."
        value={s.rateKgPerHl ?? ""}
        onChange={(v) =>
          setS({ ...s, rateKgPerHl: v === "" ? null : Number(v) })
        }
        min={1}
        max={1000}
        decimalSeparator=","
        disabled={!canEdit}
      />
      <Title order={3} mt="sm">
        Jeunes vignes
      </Title>
      <Text size="sm" c="dimmed">
        Les produits d'une appellation connue (Cognac) suivent leur règle. Pour
        les autres : première vendange la N-ième année qui suit la plantation,
        si elle est faite au plus tard le jour indiqué, un an plus tard sinon.
      </Text>
      <Group grow>
        <NumberInput
          label="Années avant la première vendange"
          value={s.productionDelayYears}
          onChange={(v) => setS({ ...s, productionDelayYears: Number(v) || 0 })}
          min={0}
          max={10}
          disabled={!canEdit}
        />
        <TextInput
          label="Plantée au plus tard le (MM-JJ)"
          value={s.plantedBy}
          onChange={(e) => setS({ ...s, plantedBy: e.currentTarget.value })}
          error={
            /^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/.test(s.plantedBy)
              ? undefined
              : "Format MM-JJ, par exemple 07-31"
          }
          disabled={!canEdit}
        />
      </Group>
      <Text size="sm">
        Début de la campagne viticole : 1ᵉʳ novembre (réglé sur les activités
        viticoles).
      </Text>
      <Title order={3} mt="sm">
        Rendement maximal autorisé
      </Title>
      {years.length > 0 && (
        <Table fz="sm" aria-label="Rendements maximaux">
          <Table.Tbody>
            {years.map((y) => (
              <Table.Tr key={y}>
                <Table.Td>Vendange {y}</Table.Td>
                <Table.Td>
                  <NumberInput
                    size="xs"
                    aria-label={`Rendement maximal ${y} (hl/ha)`}
                    value={s.maxYield[y]!.hlPerHa}
                    onChange={(v) =>
                      setS({
                        ...s,
                        maxYield: {
                          ...s.maxYield,
                          [y]: { ...s.maxYield[y]!, hlPerHa: Number(v) },
                        },
                      })
                    }
                    min={1}
                    max={1000}
                    decimalSeparator=","
                    suffix=" hl/ha"
                    disabled={!canEdit}
                  />
                </Table.Td>
                <Table.Td w={40}>
                  {canEdit && (
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      aria-label={`Retirer ${y}`}
                      onClick={() =>
                        setS({
                          ...s,
                          maxYield: Object.fromEntries(
                            Object.entries(s.maxYield).filter(([k]) => k !== y),
                          ),
                        })
                      }
                    >
                      <Trash2 size={14} />
                    </ActionIcon>
                  )}
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
      {canEdit && (
        <Group align="flex-end">
          <NumberInput
            label="Campagne"
            value={year}
            onChange={(v) => setYear(v === "" ? "" : Number(v))}
            min={2000}
            max={2100}
            w={140}
          />
          <Button
            variant="light"
            disabled={year === "" || String(year) in s.maxYield}
            onClick={() =>
              setS({
                ...s,
                maxYield: { ...s.maxYield, [String(year)]: { hlPerHa: 100 } },
              })
            }
          >
            Ajouter
          </Button>
        </Group>
      )}
      {save.error && (
        <Alert color="brique">
          {save.error instanceof ApiError
            ? (save.error.detail ?? save.error.title)
            : String(save.error)}
        </Alert>
      )}
      {canEdit && (
        <Button
          w="fit-content"
          onClick={() => save.mutate(s)}
          loading={save.isPending}
          disabled={
            !/^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/.test(s.plantedBy)
          }
        >
          Enregistrer
        </Button>
      )}
    </Stack>
  );
}
