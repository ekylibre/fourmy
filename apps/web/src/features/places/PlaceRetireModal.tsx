import { useEffect, useState } from "react";
import { Alert, Button, Group, Loader, Modal, Select, Stack, Table, Text, TextInput, Title } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { PLACE_KIND_LABELS, type PlaceAt, type PlaceRetirePreview } from "@fourmy/contracts";
import { ApiError } from "../../app/api";
import { useFarm } from "../../app/farm";
import { errorMessage } from "../../components/RouteError";
import { useRetirePlace, useRetirePreview } from "./queries";

const RETIRE = "__retire__";
const NONE = "__none__";
const today = () => new Date().toISOString().slice(0, 10);
const frDay = (d: string) => d.split("-").reverse().join("/");

type Choices = { containers: Record<string, string>; stock: string | null; children: Record<string, string> };

/** Destinations proposées par l'aperçu, sans écraser ce que l'utilisateur a déjà choisi. */
function withSuggestions(p: PlaceRetirePreview, prev: Choices): Choices {
  return {
    containers: Object.fromEntries(p.containers.map((c) => [c.id, prev.containers[c.id] ?? c.suggestedPlaceId ?? ""])),
    stock: prev.stock ?? p.suggestedStockPlaceId,
    children: Object.fromEntries(p.children.map((c) => [c.id, prev.children[c.id] ?? c.suggestedParentId ?? (c.kind === "room" ? "" : NONE)])),
  };
}

/**
 * Retirer un lieu à une date (issue #230, D7, F15 à F17) : on choisit d'abord
 * où vont ses contenants, son stock et ses locaux. Le lieu reste visible sur
 * la frise avant la date.
 */
export function PlaceRetireModal({ place, places, onClose }: { place: PlaceAt; places: PlaceAt[]; onClose: () => void }) {
  const farm = useFarm();
  const [on, setOn] = useState(today());
  const query = useRetirePreview(farm.id, place.id, on);
  const [fresh, setFresh] = useState<PlaceRetirePreview | null>(null);
  const [changed, setChanged] = useState(false);
  const [choices, setChoices] = useState<Choices>({ containers: {}, stock: null, children: {} });
  const retire = useRetirePlace(farm.id, place.id);
  const preview = fresh?.on === on ? fresh : query.data;

  useEffect(() => {
    if (preview) setChoices((prev) => withSuggestions(preview, prev));
  }, [preview]);

  const others = places.filter((p) => p.id !== place.id);
  const movable = others.filter((p) => p.role !== "fallback").map((p) => ({ value: p.id, label: p.name }));
  const stockPlaces = others.map((p) => ({ value: p.id, label: p.name }));
  const buildings = others.filter((p) => p.version.kind === "building").map((p) => ({ value: p.id, label: p.name }));

  const ready =
    preview &&
    !preview.blockers.length &&
    preview.containers.every((c) => choices.containers[c.id]) &&
    (!preview.stock.length || choices.stock) &&
    preview.children.every((c) => choices.children[c.id]);

  const submit = () => {
    if (!preview) return;
    retire.mutate(
      {
        on,
        containers: preview.containers.map((c) => ({ id: c.id, to: choices.containers[c.id] === RETIRE ? { retire: true as const } : { placeId: choices.containers[c.id]! } })),
        stock: preview.stock.length && choices.stock ? { placeId: choices.stock } : null,
        children: preview.children.map((c) => {
          const v = choices.children[c.id]!;
          return { id: c.id, to: v === RETIRE ? { retire: true as const } : { parentId: v === NONE ? null : v } };
        }),
      },
      {
        onSuccess: () => {
          notifications.show({ color: "lichen", message: `« ${place.name} » retiré au ${frDay(on)}.` });
          onClose();
        },
        onError: (e) => {
          const next = e instanceof ApiError && e.status === 409 ? (e.body?.preview as PlaceRetirePreview | undefined) : undefined;
          if (next) {
            setFresh(next);
            setChanged(true);
            retire.reset();
          }
        },
      },
    );
  };

  return (
    <Modal opened onClose={onClose} title={`Retirer ${place.name}`} size="lg">
      <Stack component="form" aria-label="Retrait du lieu" onSubmit={(e) => (e.preventDefault(), ready && submit())}>
        <Text size="sm">
          À partir de cette date, le lieu n'apparaît plus. Avant, la frise le montre toujours avec ce qu'il contenait. Choisissez d'abord où va ce qu'il contient.
        </Text>
        <TextInput
          type="date"
          label="Retiré le"
          value={on}
          onChange={(e) => {
            setOn(e.currentTarget.value);
            setChanged(false);
          }}
          required
        />
        {query.isLoading && <Loader size="sm" />}
        {query.error && <Alert color="brique">{errorMessage(query.error)}</Alert>}
        {changed && (
          <Alert color="paille" variant="light">
            Le contenu du lieu a changé depuis l'aperçu : vérifiez les destinations.
          </Alert>
        )}
        {preview?.blockers.map((b) => (
          <Alert key={b.kind} color="brique" variant="light">
            {b.label}
          </Alert>
        ))}
        {preview && !preview.blockers.length && (
          <>
            {preview.containers.length > 0 && (
              <Stack gap={4}>
                <Title order={4}>Contenants</Title>
                <Table aria-label="Contenants à déplacer">
                  <Table.Tbody>
                    {preview.containers.map((c) => (
                      <Table.Tr key={c.id}>
                        <Table.Td>
                          {c.name}
                          <Text span size="xs" c="dimmed">
                            {" "}
                            · {Math.round(c.volumeL).toLocaleString("fr-FR")} l
                          </Text>
                        </Table.Td>
                        <Table.Td w="55%">
                          <Select
                            aria-label={`Destination de ${c.name}`}
                            data={[...movable, ...(c.volumeL < 1e-3 ? [{ value: RETIRE, label: "Réformer (vide)" }] : [])]}
                            value={choices.containers[c.id] || null}
                            onChange={(v) => v && setChoices({ ...choices, containers: { ...choices.containers, [c.id]: v } })}
                            allowDeselect={false}
                          />
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Stack>
            )}
            {preview.stock.length > 0 && (
              <Stack gap={4}>
                <Title order={4}>Stock rangé ici</Title>
                <Text size="sm">
                  {preview.stock.map((s) => `${s.articleName}${s.lotCode ? ` (${s.lotCode})` : ""} : ${s.quantity.toLocaleString("fr-FR")} ${s.unit}`).join(" · ")}
                </Text>
                <Select
                  label="Transférer le stock vers"
                  data={stockPlaces}
                  value={choices.stock}
                  onChange={(v) => setChoices({ ...choices, stock: v })}
                  allowDeselect={false}
                />
              </Stack>
            )}
            {preview.children.length > 0 && (
              <Stack gap={4}>
                <Title order={4}>Locaux et lieux de stockage rattachés</Title>
                {preview.children.map((c) => (
                  <Select
                    key={c.id}
                    label={`${c.name} (${PLACE_KIND_LABELS[c.kind].toLowerCase()})`}
                    data={[
                      ...buildings.map((b) => ({ value: b.value, label: `Rattacher à ${b.label}` })),
                      ...(c.kind === "storage" ? [{ value: NONE, label: "Sans bâtiment" }] : []),
                      { value: RETIRE, label: "Retirer aussi (s'il est vide)" },
                    ]}
                    value={choices.children[c.id] || null}
                    onChange={(v) => v && setChoices({ ...choices, children: { ...choices.children, [c.id]: v } })}
                    allowDeselect={false}
                  />
                ))}
              </Stack>
            )}
            {!preview.containers.length && !preview.stock.length && !preview.children.length && <Text size="sm">Le lieu est vide à cette date.</Text>}
          </>
        )}
        {retire.error && <Alert color="brique">{errorMessage(retire.error)}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" color="brique" loading={retire.isPending} disabled={!ready}>
            Retirer le {frDay(on)}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
