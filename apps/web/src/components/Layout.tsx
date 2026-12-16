import {
  ActionIcon,
  Anchor,
  AppShell,
  Badge,
  Box as MBox,
  Indicator,
  Tooltip,
  Burger,
  Button,
  Group,
  NavLink,
  Stack,
  Text,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useHasVine } from "../features/vine/queries";
import {
  BadgeCheck,
  Box,
  Building,
  Boxes,
  Grid3x3,
  Leaf,
  ClipboardList,
  Database,
  Euro,
  FileText,
  LayoutDashboard,
  Map,
  Plug,
  Scale,
  Wine,
  Grape,
  FlaskConical,
  Sprout,
  Tractor,
  Wheat,
  type LucideIcon,
} from "lucide-react";
import { Link, Outlet, useLocation } from "react-router";
import { Wordmark } from "@fourmy/ui-lyvre";
import type { AccessModule } from "@fourmy/contracts";
import { moduleOpen, useFarm, type MyFarm } from "../app/farm";
import { useAt } from "../app/at";
import { useDemo } from "../app/demo";
import { useIsStaging } from "../app/environment";
import { StagingHelpButton } from "./StagingHelp";
import { useControlAvailability } from "../features/certification/controls";
import { useProposals } from "../features/proposals/queries";
import { Timeline } from "./Timeline";
import { UserMenu } from "./UserMenu";
import { SampleDataBanner } from "./SampleDataBanner";

/**
 * `when` : entrée affichée seulement si une parcelle porte cette certification pendant la campagne de la frise (D2),
 * ou, pour `vine`, si la ferme a une activité viticole (lot VI6).
 */
/**
 * `module` : module des droits d'accès (lot AM3) — l'entrée disparaît pour un
 * invité restreint qui ne l'a pas ; `noGuest` : jamais pour un invité (écrans
 * qui reposent sur des routes fermées aux accès restreints).
 */
type NavItem = {
  path: string;
  label: string;
  icon: LucideIcon;
  ownerOnly?: boolean;
  when?: "hve" | "ab" | "vine";
  module?: AccessModule;
  noGuest?: boolean;
};
type NavGroup = {
  label: string;
  icon: LucideIcon;
  ownerOnly?: boolean;
  children: NavItem[];
};
type NavEntry = NavItem | NavGroup;

/**
 * Menu (retours du 10/11/2026) : sections et sous-menus. Les routes ne
 * changent pas ; Entretien et Attelages types restent sous Matériels.
 * Équipe et Ma ferme sont passés dans le menu du compte (onglets de « Ma
 * ferme », claudedocs/besoins_navigation_compte.md).
 */
export const NAVIGATION: NavEntry[] = [
  { path: "", label: "Tableau de bord", icon: LayoutDashboard, noGuest: true },
  {
    label: "Cartes",
    icon: Map,
    children: [
      { path: "/map", label: "Plan 2D", icon: Map, module: "parcels" },
      { path: "/3d-plan", label: "Plan 3D", icon: Box, noGuest: true },
      {
        path: "/prescriptions",
        label: "Modulation",
        icon: Grid3x3,
        module: "fertilization",
      },
    ],
  },
  {
    path: "/activities",
    label: "Activités",
    icon: Sprout,
    module: "activities",
  },
  {
    path: "/interventions",
    label: "Interventions",
    icon: ClipboardList,
    module: "interventions",
  },
  {
    label: "Vigne",
    icon: Grape,
    children: [
      {
        path: "/vine/plantings",
        label: "Plantations",
        icon: Grape,
        when: "vine",
        module: "parcels",
      },
      {
        path: "/vine/harvest",
        label: "Vendanges",
        icon: Grape,
        when: "vine",
        module: "parcels",
      },
      {
        path: "/cellar/distillation",
        label: "Distillation",
        icon: Wine,
        when: "vine",
        module: "stocks",
      },
      {
        path: "/cellar/spirits",
        label: "Eaux-de-vie",
        icon: Wine,
        when: "vine",
        module: "stocks",
      },
    ],
  },
  {
    path: "/equipments",
    label: "Matériels",
    icon: Tractor,
    module: "equipments",
  },
  { path: "/economics", label: "Économique", icon: Euro, module: "economics" },
  {
    label: "Stocks",
    icon: Boxes,
    children: [
      {
        path: "/stocks",
        label: "État des stocks",
        icon: Boxes,
        module: "stocks",
      },
      { path: "/seeds", label: "Semences", icon: Wheat, module: "stocks" },
      {
        path: "/phyto",
        label: "Produits phyto",
        icon: FlaskConical,
        module: "phyto",
      },
      {
        path: "/fertilizers",
        label: "Fertilisants",
        icon: Leaf,
        module: "fertilization",
      },
      { path: "/cellar", label: "Chai", icon: Wine, module: "stocks" },
    ],
  },
  {
    label: "Réglementaire",
    icon: Scale,
    children: [
      {
        path: "/register",
        label: "Registre phyto",
        icon: FileText,
        module: "phyto",
      },
      {
        path: "/fertilization",
        label: "Fertilisation azotée",
        icon: Leaf,
        module: "fertilization",
      },
      { path: "/pac", label: "PAC", icon: FileText, module: "parcels" },
      {
        path: "/control/hve",
        label: "Contrôle HVE",
        icon: BadgeCheck,
        when: "hve",
        module: "certifications",
      },
      {
        path: "/control/ab",
        label: "Contrôle AB",
        icon: BadgeCheck,
        when: "ab",
        module: "certifications",
      },
      {
        path: "/control/cognac",
        label: "Conformité Cognac",
        icon: BadgeCheck,
        when: "vine",
        module: "certifications",
      },
    ],
  },
  {
    label: "Interopérabilité",
    icon: Plug,
    ownerOnly: true,
    children: [
      { path: "/integrations", label: "Intégrations", icon: Plug },
      { path: "/imports", label: "Imports", icon: Database },
    ],
  },
];

const isGroup = (e: NavEntry): e is NavGroup => "children" in e;

/** Entrée ouverte au compte (rôle et droits ; la disponibilité des contrôles se vérifie à part). */
export function navAllowed(farm: MyFarm, e: NavItem): boolean {
  if (e.ownerOnly && farm.role !== "owner") return false;
  if (farm.role !== "guest") return true;
  return !e.noGuest && (!e.module || moduleOpen(farm, e.module));
}

/** Première page d'un invité restreint (il n'a pas de tableau de bord), ou null s'il n'a rien. */
export function guestHome(farm: MyFarm): string | null {
  for (const e of NAVIGATION) {
    if (isGroup(e)) {
      if (e.ownerOnly && farm.role !== "owner") continue;
      const first = e.children.find((c) => !c.when && navAllowed(farm, c));
      if (first) return first.path;
    } else if (navAllowed(farm, e)) return e.path;
  }
  return null;
}

/** Entrée active : égalité pour le tableau de bord, préfixe de segment sinon. */
export function isActivePath(current: string, path: string): boolean {
  return path === ""
    ? current === "" || current === "/"
    : current === path || current.startsWith(`${path}/`);
}

/** Coquille : en-tête, navigation (night), frise temporelle, contenu. */
export function Layout() {
  const farm = useFarm();
  const demo = useDemo().data;
  const staging = useIsStaging();
  const [opened, { toggle, close }] = useDisclosure();
  const { day } = useAt();
  const availability = useControlAvailability(
    farm.id,
    Number(day.slice(0, 4)),
  ).data;
  const location = useLocation();
  const base = `/f/${farm.id}`;
  const current = location.pathname.slice(base.length);
  const hasVine = useHasVine(farm.id, Number(day.slice(0, 4)));
  const visible = (e: NavItem) =>
    navAllowed(farm, e) &&
    (!e.when || (e.when === "vine" ? hasVine : !!availability?.[e.when]));
  const linkTo = (path: string) => `${base}${path}${location.search}`; // garde ?at=
  // Sous-menus : ouverts sur la section active, sinon au clic.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const item = ({ path, label, icon: Icon }: NavItem) => (
    <NavLink
      key={path}
      component={Link}
      to={linkTo(path)}
      label={label}
      leftSection={<Icon size={18} />}
      active={isActivePath(current, path)}
      onClick={close}
    />
  );

  return (
    <AppShell
      header={{ height: 56 }}
      navbar={{ width: 240, breakpoint: "sm", collapsed: { mobile: !opened } }}
      padding={0}
    >
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between" wrap="nowrap">
          <Group gap="md" wrap="nowrap">
            <Burger
              opened={opened}
              onClick={toggle}
              hiddenFrom="sm"
              size="sm"
              aria-label="Menu"
            />
            <MBox visibleFrom="xs">
              <Link to="/farms" style={{ textDecoration: "none" }}>
                <Wordmark />
              </Link>
            </MBox>
            {/* « Ma ferme » à côté du logo (retour de recette du 16/12), et non plus sur le tableau de bord. */}
            {farm.role !== "guest" && (
              <Button component={Link} to={`${base}/farm`} variant="light" size="compact-sm" leftSection={<Building size={16} />}>
                Ma ferme
              </Button>
            )}
            {staging && (
              <Tooltip
                label="Recette : environnement de test d'Ekylibre, séparé de la production"
                multiline
                w={280}
              >
                <Badge color="brique" variant="filled" aria-label="Recette">
                  Recette
                </Badge>
              </Tooltip>
            )}
            {staging && <StagingHelpButton farmId={farm.id} />}
            {demo && (
              <Tooltip
                label={`Démonstration (jeu ${demo.version}, licence CC BY-SA 4.0) : données remises à zéro chaque nuit`}
                multiline
                w={280}
              >
                <Badge
                  color="orange"
                  variant="light"
                  aria-label="Démonstration"
                >
                  Démo
                </Badge>
              </Tooltip>
            )}
          </Group>
          <Group gap="sm" wrap="nowrap">
            {farm.role === "owner" && <ProposalsButton farmId={farm.id} />}
            <UserMenu />
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar className="lv-nav" p="sm">
        <Stack gap={4} component="nav" aria-label="Menu principal">
          {NAVIGATION.filter((e) => !e.ownerOnly || farm.role === "owner").map(
            (entry) => {
              if (!isGroup(entry)) return visible(entry) ? item(entry) : null;
              if (!entry.children.some(visible)) return null;
              const active = entry.children.some((c) =>
                isActivePath(current, c.path),
              );
              const Icon = entry.icon;
              return (
                <NavLink
                  key={entry.label}
                  component="button"
                  type="button"
                  aria-expanded={toggled[entry.label] ?? active}
                  label={entry.label}
                  leftSection={<Icon size={18} />}
                  active={active && !(toggled[entry.label] ?? active)}
                  opened={toggled[entry.label] ?? active}
                  onChange={(o) =>
                    setToggled((t) => ({ ...t, [entry.label]: o }))
                  }
                  childrenOffset={18}
                >
                  {entry.children.filter(visible).map(item)}
                </NavLink>
              );
            },
          )}
        </Stack>
        <AppVersion />
      </AppShell.Navbar>

      <AppShell.Main>
        <Timeline />
        <div style={{ padding: "var(--mantine-spacing-lg)" }}>
          <SampleDataBanner />
          <Outlet />
        </div>
      </AppShell.Main>
    </AppShell>
  );
}

/**
 * Propositions des accès externes (lot AM8) : le logo de Fourmy en haut à
 * droite, avec le nombre de propositions en attente, mène à « À valider ».
 */
function ProposalsButton({ farmId }: { farmId: string }) {
  const pending = useProposals(farmId, "pending").data?.pending ?? 0;
  const label = pending
    ? `${pending} proposition${pending > 1 ? "s" : ""} à valider`
    : "Propositions à valider";
  return (
    <Tooltip label={label}>
      <Indicator
        label={pending}
        size={16}
        color="brique"
        disabled={!pending}
        offset={4}
      >
        <ActionIcon
          component={Link}
          to={`/f/${farmId}/a-valider`}
          variant="subtle"
          size="lg"
          radius="md"
          aria-label={label}
        >
          <img src="/favicon.svg" alt="" width={28} height={28} />
        </ActionIcon>
      </Indicator>
    </Tooltip>
  );
}

/** Page des nouveautés du site public. */
export const CHANGELOG_URL = "https://fourmy.org/changelog";

/**
 * Version de l'application en pied de menu (besoins_navigation_compte.md
 * §3.4) : lue dans /version.json, publié par le site (même calcul, depuis
 * l'historique Git) et relayé par le nginx de l'application ; en local,
 * servi par Vite. Sans réponse : « Version de développement », sans lien.
 */
function AppVersion() {
  const version = useQuery({
    queryKey: ["app-version"],
    queryFn: async () => {
      const r = await fetch("/version.json");
      if (!r.ok) return null;
      const body = (await r.json().catch(() => null)) as {
        version?: unknown;
      } | null;
      return typeof body?.version === "string" ? body.version : null;
    },
    retry: false,
    staleTime: Infinity,
  });
  return (
    <Text className="lv-nav-foot" mt="auto" pt="md">
      {version.data ? (
        <Anchor
          href={CHANGELOG_URL}
          target="_blank"
          rel="noopener"
          inherit
          c="inherit"
          aria-label={`Version ${version.data}, nouveautés sur fourmy.org`}
        >
          Version {version.data}
        </Anchor>
      ) : (
        "Version de développement"
      )}
    </Text>
  );
}
