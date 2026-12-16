import { useRef, useState } from "react";
import { Alert, Anchor, Button, Center, Code, Divider, Group, Paper, PasswordInput, Stack, Text, TextInput, Title } from "@mantine/core";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router";
import { Wordmark } from "@fourmy/ui-lyvre";
import { useDemo, type DemoLogin } from "../../app/demo";
import { mailtoAddress, useIsStaging, useStagingHelp } from "../../app/environment";
import { ALTCHA_REFUSED, DEV_EMAIL, sessionQuery, signIn, signInWithSso, ssoRefusal, useSso } from "../../app/session";
import { DemoAltcha, type DemoAltchaHandle } from "./DemoAltcha";

/**
 * Requête d'autorisation OAuth à reprendre après la connexion : les paramètres
 * d'origine, sans la signature ajoutée par le serveur (`sig`, `ba_*`).
 */
export function oauthResume(params: URLSearchParams): string | null {
  if (!params.has("sig") || !params.has("client_id")) return null;
  const q = new URLSearchParams();
  for (const [k, v] of params) if (k !== "sig" && !k.startsWith("ba_") && k !== "next") q.append(k, v);
  return `/api/auth/oauth2/authorize?${q}`;
}

/**
 * Connexion par compte local (better-auth). Les comptes sont créés par
 * l'administrateur puis rattachés à une ferme par son responsable. Sur la
 * plateforme Ekylibre, connexion aussi par le compte Ekylibre (Keycloak).
 */
export function LoginPage() {
  const [email, setEmail] = useState(DEV_EMAIL);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // Retour après connexion (invitation, page protégée, agrirouter) : un chemin interne seulement.
  const [params] = useSearchParams();
  const next = params.get("next");
  const target = next && /^\/(?!\/)/.test(next) ? next : "/farms";
  // Connexion demandée par le serveur d'autorisation OAuth (lot AM5) : on reprend l'autorisation.
  const oauth = oauthResume(params);
  // Instance de démonstration : comptes de visiteur affichés, comme sur demo.lyvre.org.
  const demo = useDemo().data;
  const staging = useIsStaging();
  const help = useStagingHelp();
  const sso = useSso().data;
  const [ssoPending, setSsoPending] = useState(false);
  const refused = ssoRefusal(params);
  const logins = demo?.logins ?? [];
  // Démo protégée par ALTCHA : preuve de travail calculée à l'ouverture, jointe à la connexion.
  const altcha = useRef<DemoAltchaHandle>(null);
  const fill = (l: DemoLogin) => {
    setEmail(l.email);
    setPassword(l.password);
  };

  return (
    <Center mih="100vh" p="md">
      <Paper p="xl" w={420} maw="100%">
        <Stack>
          <Wordmark style={{ fontSize: "2rem" }} />
          <Title order={2}>Connexion</Title>
          {oauth && (
            <Text size="sm">Une application demande l'accès à vos données Fourmy. Connectez-vous pour choisir ce que vous lui ouvrez.</Text>
          )}
          {DEV_EMAIL && (
            <Alert color="ardoise" title="Développement">
              Compte de <code>seed:dev</code> prérempli ; son mot de passe est affiché par la commande.
            </Alert>
          )}
          {logins.length > 0 && (
            <Alert color="lichen" title="Démonstration">
              <Stack gap="xs">
                <Text size="sm">Ferme fictive GAEC JOULIN, partagée entre visiteurs et remise à zéro chaque nuit.</Text>
                {logins.map((l) => (
                  <Stack key={l.email} gap={4}>
                    <Text size="sm">
                      {l.role === "owner" ? "Exploitant" : "Ouvrier (vue terrain)"} : <Code>{l.email}</Code> · mot de passe :{" "}
                      <Code>{l.password}</Code>
                    </Text>
                    <Group>
                      <Button size="xs" variant="light" onClick={() => fill(l)}>
                        {l.role === "owner" ? "Remplir les identifiants" : "Remplir (ouvrier)"}
                      </Button>
                    </Group>
                  </Stack>
                ))}
              </Stack>
            </Alert>
          )}
          {sso && (
            <Stack gap="xs">
              {refused && <Alert color="brique">{refused}</Alert>}
              <Button
                variant="filled"
                loading={ssoPending}
                onClick={async () => {
                  setError(null);
                  setSsoPending(true);
                  const failure = await signInWithSso(sso.provider, oauth ?? target);
                  // Sans erreur, le navigateur part chez Keycloak.
                  if (failure) {
                    setSsoPending(false);
                    setError(failure);
                  }
                }}
              >
                Se connecter avec mon compte {sso.name}
              </Button>
              <Divider label="ou avec un compte Fourmy" labelPosition="center" />
            </Stack>
          )}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setError(null);
              setPending(true);
              let proof: string | undefined;
              if (demo?.altcha) {
                proof = await altcha.current?.waitPayload().catch(() => undefined);
                if (!proof) {
                  setPending(false);
                  altcha.current?.reset();
                  return setError(ALTCHA_REFUSED);
                }
              }
              const failure = await signIn(email, password, proof);
              setPending(false);
              // Preuve à usage unique : nouveau défi après tout échec (mot de passe faux compris).
              if (failure) {
                altcha.current?.reset();
                return setError(failure);
              }
              // Session relue AVANT de naviguer : la page visée ne doit pas trouver l'ancienne réponse
              // « non connecté » en cache (sinon retour ici, et second clic nécessaire).
              await queryClient.fetchQuery({ ...sessionQuery, staleTime: 0 });
              if (oauth) return globalThis.location.assign(oauth);
              navigate(target);
            }}
          >
            <Stack>
              {staging && (
                <Alert color="brique" title="Recette" role="note">
                  Environnement de test d'Ekylibre : vos données y restent séparées de la production.
                  {help && (
                    <>
                      {" "}
                      Une question ?{" "}
                      {/* mailto : même onglet (un nouvel onglet resterait vide), adresse en clair. */}
                      {mailtoAddress(help) ? (
                        <>
                          <Anchor href={help} inherit>
                            Écrire au support de la recette
                          </Anchor>{" "}
                          (<Code>{mailtoAddress(help)}</Code>)
                        </>
                      ) : (
                        <Anchor href={help} target="_blank" rel="noopener noreferrer" inherit>
                          Écrire au support de la recette
                        </Anchor>
                      )}
                    </>
                  )}
                </Alert>
              )}
              <TextInput
                label="E-mail"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.currentTarget.value)}
                autoComplete="username"
                required
              />
              <PasswordInput
                label="Mot de passe"
                value={password}
                onChange={(e) => setPassword(e.currentTarget.value)}
                autoComplete="current-password"
                required
              />
              {error && <Alert color="brique">{error}</Alert>}
              {demo?.altcha && <DemoAltcha ref={altcha} />}
              <Button type="submit" loading={pending} variant={sso ? "default" : "filled"}>
                Se connecter
              </Button>
            </Stack>
          </form>
          {logins.length === 0 && (
            <Text size="xs" c="dimmed">
              Pas encore de compte ? Demandez-le au responsable de votre ferme.
            </Text>
          )}
        </Stack>
      </Paper>
    </Center>
  );
}
