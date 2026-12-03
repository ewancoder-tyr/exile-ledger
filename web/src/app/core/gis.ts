// Google Identity Services (https://developers.google.com/identity/gsi/web/reference/js-reference).
// Minimal hand-written types for the parts we use; the script is loaded on demand, never bundled.

import { tr } from './i18n';

export interface GisCredentialResponse {
  /** The ID token (a JWT) to hand to the server. */
  credential: string;
  select_by?: string;
}

export interface GisIdConfig {
  client_id: string;
  callback: (response: GisCredentialResponse) => void;
  auto_select?: boolean;
  cancel_on_tap_outside?: boolean;
  ux_mode?: 'popup' | 'redirect';
  itp_support?: boolean;
}

export interface GisButtonOptions {
  type?: 'standard' | 'icon';
  theme?: 'outline' | 'filled_blue' | 'filled_black';
  size?: 'large' | 'medium' | 'small';
  text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
  shape?: 'rectangular' | 'pill' | 'circle' | 'square';
  logo_alignment?: 'left' | 'center';
  width?: number;
  /** Button language, e.g. 'en'; defaults to the browser's. */
  locale?: string;
}

export interface GisId {
  initialize(config: GisIdConfig): void;
  renderButton(parent: HTMLElement, options: GisButtonOptions): void;
  disableAutoSelect(): void;
}

interface GisWindow {
  google?: { accounts?: { id?: GisId } };
}

export const GIS_SRC = 'https://accounts.google.com/gsi/client';

/** Adds the GIS script to the page and resolves to `google.accounts.id` (at once if it is already there). Callers memoise. */
export function loadGis(doc: Document): Promise<GisId> {
  const ready = gisIfLoaded(doc);
  if (ready) return Promise.resolve(ready);
  return new Promise<GisId>((resolve, reject) => {
    const s = doc.createElement('script');
    s.src = GIS_SRC;
    s.async = true;
    s.defer = true;
    s.onload = () => {
      const id = (doc.defaultView as GisWindow | null)?.google?.accounts?.id;
      if (id) resolve(id);
      else reject(new Error(tr('Google sign-in did not load', 'Вход через Google не загрузился')));
    };
    s.onerror = () => reject(new Error(tr('Could not load Google sign-in (blocked or offline?)', 'Не удалось загрузить вход через Google (заблокирован или нет сети?)')));
    doc.head.appendChild(s);
  });
}

/** `google.accounts.id` if the script has already loaded, without loading it. */
export function gisIfLoaded(doc: Document): GisId | null {
  return (doc.defaultView as GisWindow | null)?.google?.accounts?.id ?? null;
}
