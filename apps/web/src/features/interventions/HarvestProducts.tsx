import { useState } from "react";
import { Button, Group, Paper, SegmentedControl, Select, Stack, Text, TextInput } from "@mantine/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Sprout } from "lucide-react";
import type { Activity, Article, HarvestArticleCreate } from "@fourmy/contracts";
import { HARVEST_ARTICLE_KINDS, HARVEST_UNITS, harvestProductSuggestions, matchingHarvestArticle, type HarvestArticleKind } from "@fourmy/domain";
import { api, ApiError, farmPath } from "../../app/api";
import { unitLabel } from "../../app/labels";

type Page<T> = { items: T[]; nextCursor: string | null };

const KIND_LABELS: Record<HarvestArticleKind, string> = { harvest: "Produit récolté", byproduct: "Coproduit" };

/**
 * Produits d'une récolte (issue #225) : une ferme sans import n'a aucun
 * article de récolte à choisir. On propose le produit d'après l'activité des
 * parcelles (repris s'il existe, créé d'un clic sinon), et un petit
 * formulaire pour en créer un autre.
 */
export function HarvestProducts({
  farmId,
  outputKinds,
  activities,
  articles,
  chosen,
  onPick,
}: {
  farmId: string;
  /** Natures de sortie de la procédure : seules la récolte et le coproduit se créent ici. */
  outputKinds: string[];
  /** Activités des parcelles récoltées, la plus représentée d'abord. */
  activities: Activity[];
  articles: Article[];
  /** Articles déjà portés par les lignes de sortie. */
  chosen: (string | null)[];
  onPick: (articleId: string) => void;
}) {
  const queryClient = useQueryClient();
  const kinds = HARVEST_ARTICLE_KINDS.filter((k) => outputKinds.includes(k));
  const suggestions = harvestProductSuggestions(activities);
  const [draft, setDraft] = useState<HarvestArticleCreate | null>(null);
  const [error, setError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: (body: HarvestArticleCreate) => api.post<Article>(farmPath(farmId, "/articles/harvest"), body),
    onSuccess: (a) => {
      // L'article rejoint tout de suite la liste du formulaire, puis le catalogue est relu.
      queryClient.setQueryData<Page<Article>>(["articles", farmId], (old) =>
        old && !old.items.some((x) => x.id === a.id) ? { ...old, items: [...old.items, a].sort((x, y) => x.name.localeCompare(y.name, "fr")) } : old,
      );
      void queryClient.invalidateQueries({ queryKey: ["articles", farmId] });
      setDraft(null);
      setError(null);
      onPick(a.id);
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : String(e)),
  });

  if (kinds.length === 0) return null;

  // Propositions de l'activité qui ne sont pas encore sur une ligne.
  const proposals = kinds.includes("harvest")
    ? suggestions
        .map((s) => ({ ...s, existing: matchingHarvestArticle(s.name, articles) }))
        .filter((s) => !s.existing || !chosen.includes(s.existing.id))
    : [];
  const kindOptions = kinds.map((k) => ({ value: k, label: KIND_LABELS[k] }));
  const open = () => {
    const first = suggestions[0];
    setError(null);
    setDraft({ name: first && !matchingHarvestArticle(first.name, articles) ? first.name : "", kind: kinds[0]!, unit: first?.unit ?? "ton" });
  };

  return (
    <Stack gap={6}>
      {proposals.length > 0 && (
        <Group gap="xs" aria-label="Produits proposés">
          <Text size="xs" c="dimmed">
            D'après l'activité :
          </Text>
          {proposals.map((s) => (
            <Button
              key={s.name}
              size="compact-xs"
              variant="light"
              leftSection={<Sprout size={12} />}
              loading={create.isPending && create.variables?.name === s.name}
              title={s.existing ? `Choisir ${s.existing.name}` : `Créer le produit ${s.name} (${unitLabel(s.unit)}) pour ${s.activityName}`}
              onClick={() => (s.existing ? onPick(s.existing.id) : create.mutate({ name: s.name, kind: s.kind, unit: s.unit }))}
            >
              {s.existing ? s.existing.name : `Créer « ${s.name} »`}
            </Button>
          ))}
        </Group>
      )}

      {draft ? (
        <Paper withBorder p="xs" bg="var(--mantine-color-body)">
          <Stack gap={6}>
            <Group align="flex-end" wrap="nowrap">
              <TextInput
                label="Nom du produit"
                placeholder="Blé tendre, paille, raisin…"
                style={{ flex: 2 }}
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })}
              />
              <Select
                label="Unité"
                w={140}
                allowDeselect={false}
                data={HARVEST_UNITS.map((u) => ({ value: u, label: unitLabel(u) }))}
                value={draft.unit}
                onChange={(v) => v && setDraft({ ...draft, unit: v })}
              />
            </Group>
            {kindOptions.length > 1 && (
              <SegmentedControl size="xs" aria-label="Nature" data={kindOptions} value={draft.kind} onChange={(v) => setDraft({ ...draft, kind: v as HarvestArticleKind })} />
            )}
            {error && (
              <Text size="xs" c="red">
                {error}
              </Text>
            )}
            <Group gap="xs">
              <Button size="xs" disabled={!draft.name.trim()} loading={create.isPending} onClick={() => create.mutate({ ...draft, name: draft.name.trim() })}>
                Créer et choisir
              </Button>
              <Button size="xs" variant="subtle" color="gray" onClick={() => setDraft(null)}>
                Annuler
              </Button>
            </Group>
          </Stack>
        </Paper>
      ) : (
        <>
          {error && (
            <Text size="xs" c="red">
              {error}
            </Text>
          )}
          <Button variant="subtle" size="xs" w="fit-content" leftSection={<Plus size={14} />} onClick={open}>
            Nouveau produit récolté
          </Button>
        </>
      )}
    </Stack>
  );
}
