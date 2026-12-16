import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  Alert,
  Anchor,
  Button,
  Code,
  CopyButton,
  Group,
  Modal,
  Stack,
  Text,
  TextInput,
  Textarea,
} from "@mantine/core";
import { api, ApiError } from "../app/api";
import { mailtoAddress, useStagingHelp, useStagingSupportForm } from "../app/environment";

const SUBJECT_MAX = 150;
const MESSAGE_MAX = 5000;

/**
 * Lien d'aide de repli : adresse affichée en clair (copiable) et `mailto:` dans le même onglet
 * (un nouvel onglet resterait vide) ; une page web d'aide s'ouvre, elle, dans un nouvel onglet.
 */
export function HelpFallback({ help }: { help: string }) {
  const address = mailtoAddress(help);
  if (!address) {
    return (
      <Text size="sm">
        <Anchor href={help} target="_blank" rel="noopener noreferrer" inherit>
          Ouvrir la page du support de la recette
        </Anchor>
      </Text>
    );
  }
  return (
    <Stack gap={4}>
      <Text size="sm">Écrivez au support de la recette :</Text>
      <Group gap="xs" wrap="nowrap">
        <Code data-testid="help-address">{address}</Code>
        <CopyButton value={address}>
          {({ copied, copy }) => (
            <Button size="compact-xs" variant="subtle" onClick={copy}>
              {copied ? "Copiée" : "Copier"}
            </Button>
          )}
        </CopyButton>
        <Anchor href={help} size="sm">
          Ouvrir la messagerie
        </Anchor>
      </Group>
    </Stack>
  );
}

/** Erreur lisible pour l'utilisateur, et repli vers l'adresse du support (503, compte non reconnu). */
function describe(error: unknown): { text: string; fallback: boolean } {
  if (error instanceof ApiError) {
    if (error.status === 503) return { text: error.detail ?? "Le support est indisponible pour le moment.", fallback: true };
    return { text: error.detail ?? error.title, fallback: error.status === 403 };
  }
  return { text: "Envoi impossible : vérifiez votre connexion.", fallback: true };
}

function SupportForm({ farmId, onClose }: { farmId: string; onClose: () => void }) {
  const help = useStagingHelp();
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  // Clé d'idempotence tirée à l'ouverture : un double envoi ne crée qu'un ticket.
  const [requestId] = useState(() => crypto.randomUUID());
  const send = useMutation({
    mutationFn: () =>
      api.post<{ ticket_number: string }>("/support/tickets", {
        farm_id: farmId,
        subject: subject.trim(),
        message: message.trim(),
        request_id: requestId,
        page_url: globalThis.location?.href,
      }),
  });

  if (send.isSuccess) {
    return (
      <Stack>
        <Alert color="lichen" title="Demande envoyée" role="status">
          Demande n° {send.data.ticket_number} envoyée, la réponse arrivera par e-mail.
        </Alert>
        <Group justify="flex-end">
          <Button onClick={onClose}>Fermer</Button>
        </Group>
      </Stack>
    );
  }

  const ready = subject.trim().length > 0 && message.trim().length > 0;
  const failure = send.isError ? describe(send.error) : null;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !send.isPending) send.mutate();
      }}
    >
      <Stack>
        <Text size="sm" c="dimmed">
          Votre demande part au support de la recette avec votre compte Ekylibre et cette ferme ; la réponse arrivera par e-mail.
        </Text>
        <TextInput
          label="Objet"
          required
          maxLength={SUBJECT_MAX}
          value={subject}
          onChange={(e) => setSubject(e.currentTarget.value)}
          data-autofocus
        />
        <Textarea
          label="Message"
          required
          autosize
          minRows={5}
          maxRows={14}
          maxLength={MESSAGE_MAX}
          value={message}
          onChange={(e) => setMessage(e.currentTarget.value)}
        />
        {failure && (
          <Alert color="brique" title="Demande non envoyée" role="alert">
            <Stack gap="xs">
              <Text size="sm">{failure.text}</Text>
              {failure.fallback && help && <HelpFallback help={help} />}
            </Stack>
          </Alert>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" disabled={!ready || send.isPending} loading={send.isPending}>
            Envoyer
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

/**
 * Bouton « Aide de la recette » du bandeau : formulaire identifié (ticket Zammad créé par billing)
 * quand il est ouvert, sinon l'adresse du support en clair. Rien sans l'un ni l'autre.
 */
export function StagingHelpButton({ farmId }: { farmId: string }) {
  const form = useStagingSupportForm();
  const help = useStagingHelp();
  const [opened, setOpened] = useState(false);
  if (!form && !help) return null;
  return (
    <>
      <Anchor component="button" type="button" size="sm" c="brique" onClick={() => setOpened(true)}>
        Aide de la recette
      </Anchor>
      <Modal opened={opened} onClose={() => setOpened(false)} title="Aide de la recette" size="lg">
        {/* Remonté à chaque ouverture : formulaire vide et nouvelle clé d'idempotence. */}
        {opened &&
          (form ? (
            <SupportForm farmId={farmId} onClose={() => setOpened(false)} />
          ) : (
            <HelpFallback help={help!} />
          ))}
      </Modal>
    </>
  );
}
