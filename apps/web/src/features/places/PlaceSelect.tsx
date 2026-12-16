import { useState } from "react";
import { Select } from "@mantine/core";
import type { PlaceKind } from "@fourmy/contracts";
import { PlaceCreateModal } from "./PlaceCreateModal";

const NEW = "__new__";

/**
 * Choix d'un bâtiment, avec « Nouveau bâtiment… » pour le propriétaire
 * (issue #230, F9) : le lieu créé est aussitôt choisi.
 */
export function PlaceSelect({
  label = "Bâtiment",
  places,
  value,
  onChange,
  canCreate,
  createKind = "building",
}: {
  label?: string;
  places: { id: string; name: string }[];
  value: string;
  onChange: (id: string) => void;
  canCreate: boolean;
  createKind?: PlaceKind;
}) {
  const [extra, setExtra] = useState<{ id: string; name: string }[]>([]);
  const [creating, setCreating] = useState(false);
  const all = [...places, ...extra.filter((e) => !places.some((p) => p.id === e.id))];
  const data = all.map((p) => ({ value: p.id, label: p.name }));
  if (canCreate) data.push({ value: NEW, label: createKind === "storage" ? "Nouveau lieu de stockage…" : "Nouveau bâtiment…" });
  return (
    <>
      <Select
        label={label}
        data={data}
        value={value || null}
        onChange={(v) => {
          if (v === NEW) setCreating(true);
          else if (v) onChange(v);
        }}
        allowDeselect={false}
      />
      {creating && (
        <PlaceCreateModal
          defaultKind={createKind}
          onCreated={(p) => {
            setExtra((e) => [...e, { id: p.id, name: p.name }]);
            onChange(p.id);
          }}
          onClose={() => setCreating(false)}
        />
      )}
    </>
  );
}
