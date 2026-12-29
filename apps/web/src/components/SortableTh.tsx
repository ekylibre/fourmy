import type { ReactNode } from "react";
import { Group, Table, UnstyledButton, type TableThProps } from "@mantine/core";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import type { Sort } from "../app/sort";

/**
 * En-tête de colonne triable (#255, conception D1) : un bouton (clavier,
 * Entrée), l'état annoncé par `aria-sort`, une flèche du sens de tri.
 */
export function SortableTh({ sortKey, sort, children, ta, ...rest }: { sortKey: string; sort: Sort; children: ReactNode } & TableThProps) {
  const dir = sort.state?.key === sortKey ? sort.state.dir : null;
  const Icon = dir === "asc" ? ArrowUp : dir === "desc" ? ArrowDown : ChevronsUpDown;
  return (
    <Table.Th aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none"} ta={ta} {...rest}>
      <UnstyledButton onClick={() => sort.cycle(sortKey)} fz="inherit" fw="inherit">
        <Group gap={4} wrap="nowrap" justify={ta === "right" ? "flex-end" : "flex-start"}>
          {children}
          <Icon size={12} aria-hidden opacity={dir ? 1 : 0.35} />
        </Group>
      </UnstyledButton>
    </Table.Th>
  );
}
