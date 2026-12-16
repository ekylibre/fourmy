import { PlacesTab } from "../places/PlacesTab";
import { useSearchParams } from "react-router";
import { Badge, Group, Stack, Tabs, Title } from "@mantine/core";
import { useFarm } from "../../app/farm";
import { useFarmProfile } from "../../app/queries";
import { ErrorAlert, Loading } from "../../components/states";
import { IdentityTab } from "./IdentityTab";
import { SitesTab } from "./SitesTab";
import { IgnTab } from "./IgnTab";
import { AccessesTab } from "./AccessesTab";
import { DisplaySettings, PreferencesTab, RegulatoryPreferencesTab, type PreferenceSection } from "./SettingsTabs";
import { TeamPage } from "../team/TeamPage";
import { VineSettingsTab } from "../vine/VineSettingsTab";
import { useHasVine } from "../vine/queries";

/**
 * « Ma ferme » (lot F1) : fiche de l'exploitation, `?tab=` pour ouvrir un
 * onglet précis (E22). Tous les membres la consultent, le responsable la
 * modifie (E3). Onglets Équipe et Préférences : claudedocs/besoins_navigation_compte.md.
 */
const TABS = ["identity", "team", "sites", "places", "ign", "accesses", "vine", "preferences", "regulatory"] as const;
type Tab = (typeof TABS)[number];
/** Anciens onglets, devenus des sections de Préférences : les liens existants restent valables. */
const LEGACY_SECTIONS: Record<string, PreferenceSection> = { maintenance: "maintenance", tracks: "tracks", brands: "brands" };

export function FarmProfilePage() {
  const farm = useFarm();
  const profile = useFarmProfile(farm.id);
  // Ferme viticole : onglet « Vigne » (lot VI6).
  const vine = useHasVine(farm.id, new Date().getFullYear());
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab") ?? "";
  const section = LEGACY_SECTIONS[raw] ?? null;
  // `?tab=spraying` (anciens liens) : les réglages de pulvérisation sont dans « Préférences réglementaires ».
  const tab: Tab = raw === "spraying" ? "regulatory" : section ? "preferences" : TABS.includes(raw as Tab) ? (raw as Tab) : "identity";

  if (profile.isLoading) return <Loading />;
  if (profile.error) return <ErrorAlert error={profile.error} />;
  const p = profile.data!;
  return (
    <Stack>
      <Group gap="sm">
        <Title order={1}>Ma ferme</Title>
        {!p.canEdit && (
          <Badge variant="light" color="gray">
            Lecture seule
          </Badge>
        )}
      </Group>
      <Tabs
        value={tab}
        keepMounted={false}
        onChange={(v) =>
          setParams(
            (prev) => {
              const n = new URLSearchParams(prev);
              n.set("tab", v ?? "identity");
              return n;
            },
            { replace: true },
          )
        }
      >
        <Tabs.List mb="md">
          <Tabs.Tab value="identity">Identité</Tabs.Tab>
          <Tabs.Tab value="team">Équipe</Tabs.Tab>
          <Tabs.Tab value="sites">Sites et cartes</Tabs.Tab>
          <Tabs.Tab value="places">Bâtiments</Tabs.Tab>
          <Tabs.Tab value="ign">Données IGN</Tabs.Tab>
          <Tabs.Tab value="accesses">Accès externes</Tabs.Tab>
          {(vine || tab === "vine") && <Tabs.Tab value="vine">Vigne</Tabs.Tab>}
          <Tabs.Tab value="preferences">Préférences</Tabs.Tab>
          <Tabs.Tab value="regulatory">Préférences réglementaires</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="team">{tab === "team" && <TeamPage embedded />}</Tabs.Panel>
        <Tabs.Panel value="places">{tab === "places" && <PlacesTab />}</Tabs.Panel>
        <Tabs.Panel value="ign">{tab === "ign" && <IgnTab />}</Tabs.Panel>
        <Tabs.Panel value="accesses">{tab === "accesses" && <AccessesTab />}</Tabs.Panel>
        <Tabs.Panel value="vine">{tab === "vine" && <VineSettingsTab farmId={farm.id} canEdit={p.canEdit} />}</Tabs.Panel>
        <Tabs.Panel value="identity">
          <IdentityTab key={JSON.stringify(p.identity)} profile={p} />
        </Tabs.Panel>
        <Tabs.Panel value="sites">
          <Stack>
            <DisplaySettings key={JSON.stringify(p.display)} profile={p} />
            <SitesTab profile={p} />
          </Stack>
        </Tabs.Panel>
        <Tabs.Panel value="preferences">{tab === "preferences" && <PreferencesTab canEdit={p.canEdit} section={section} />}</Tabs.Panel>
        <Tabs.Panel value="regulatory">{tab === "regulatory" && <RegulatoryPreferencesTab canEdit={p.canEdit} />}</Tabs.Panel>
      </Tabs>
    </Stack>
  );
}
