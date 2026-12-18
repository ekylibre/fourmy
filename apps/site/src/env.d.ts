/// <reference types="astro/client" />
interface ImportMetaEnv {
  /** URL de l'application en ligne (installation, agrirouter). */
  readonly PUBLIC_APP_URL?: string;
  /** URL de la démo publique (bouton « Essayer la démo »). */
  readonly PUBLIC_DEMO_URL?: string;
}
