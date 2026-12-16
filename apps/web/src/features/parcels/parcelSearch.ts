import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ComboboxItem, ComboboxParsedItem, OptionsFilter } from "@mantine/core";
import { api, farmPath } from "../../app/api";
import { makeMatcher, normalize } from "../interventions/search";

/**
 * Recherche de parcelles par leur nom, ou par celui de leurs cultures et
 * plantations (issue #221, récit R10 : « merlot » trouve « Grande pièce »).
 * Insensible aux accents et à la casse, tous les mots tapés (même règle que
 * la recherche des interventions).
 */

/** Texte indexé de chaque parcelle : nom et alias (`GET /land-parcels/names`). */
export function useParcelIndex(farmId: string) {
  const q = useQuery({
    queryKey: ["parcel-names", farmId],
    queryFn: () => api.get<{ items: { id: string; name: string; aliases?: string[] }[] }>(farmPath(farmId, "/land-parcels/names")),
    staleTime: 5 * 60_000,
  });
  return useMemo(() => new Map((q.data?.items ?? []).map((p) => [p.id, normalize([p.name, ...(p.aliases ?? [])].join(" \u0001 "))])), [q.data]);
}

/** Filtre d'une liste de parcelles : null si la requête est vide. */
export function parcelMatcher(index: Map<string, string>, query: string): ((id: string, label?: string) => boolean) | null {
  const match = makeMatcher(query);
  if (!match) return null;
  return (id, label) => match(`${index.get(id) ?? ""} \u0001 ${normalize(label ?? "")}`);
}

/** Filtre Mantine (Select, MultiSelect) dont les valeurs sont des identifiants de parcelle. */
export function parcelOptionsFilter(index: Map<string, string>): OptionsFilter {
  return ({ options, search }) => {
    const match = parcelMatcher(index, search);
    if (!match) return options;
    return (options as ComboboxParsedItem[]).filter((o) => "value" in o && match((o as ComboboxItem).value, (o as ComboboxItem).label));
  };
}
