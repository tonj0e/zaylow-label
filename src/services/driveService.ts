import { loadShared, saveShared } from './sharedStore';

/** Uploads packing videos to the shop's own Google Drive (folder "ZAYLOW packing videos") and makes each one viewable by link. */
declare global { interface Window { google?: any } }

const KEY = 'google_client_id';
/** The shop's own Google client ID (not a secret). It is built in so nobody has to paste it. */
const DEFAULT_CLIENT_ID = '849677893282-if9r396ag0o2ng1hji4fr749m8edrkn3.apps.googleusercontent.com';
/** The shop's Google account: the sign-in window offers it first, so videos always go to its Drive. */
const SHOP_ACCOUNT = 'zaylow223@gmail.com';
const FOLDER = 'ZAYLOW packing videos';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';

let token: { value: string; until: number } | null = null;
let folderId: string | null = null;

const loadScript = () => new Promise<void>((resolve, reject) => {
  if (window.google?.accounts?.oauth2) return resolve();
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client';
  s.onload = () => resolve();
  s.onerror = () => reject(new Error('Could not load Google sign-in. Check the internet.'));
  document.head.appendChild(s);
});

export const DriveService = {
  async getClientId(): Promise<string> {
    if (DEFAULT_CLIENT_ID) return DEFAULT_CLIENT_ID;
    const shared = await loadShared<string>(KEY);
    if (shared) return shared;
    try { return localStorage.getItem(KEY) || ''; } catch { return ''; }
  },
  async setClientId(id: string) {
    const v = id.trim();
    try { localStorage.setItem(KEY, v); } catch { /* ignore */ }
    await saveShared(KEY, v);
  },

  async accessToken(clientId: string): Promise<string> {
    if (!token) {
      try { const t = JSON.parse(localStorage.getItem('drive_token') || 'null'); if (t?.value && t.until > Date.now()) token = t; } catch { /* ignore */ }
    }
    if (token && token.until > Date.now() + 30000) return token.value;
    await loadScript();
    let linked = false;
    try { linked = localStorage.getItem('drive_linked') === '1'; } catch { /* ignore */ }
    return new Promise((resolve, reject) => {
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: SCOPE,
        hint: SHOP_ACCOUNT,
        callback: (r: any) => {
          if (r.error || !r.access_token) return reject(new Error(r.error_description || r.error || 'Google sign-in failed'));
          token = { value: r.access_token, until: Date.now() + (Number(r.expires_in) || 3000) * 1000 };
          try { localStorage.setItem('drive_linked', '1'); localStorage.setItem('drive_token', JSON.stringify(token)); } catch { /* ignore */ }
          resolve(r.access_token);
        },
        error_callback: (e: any) => reject(new Error(e?.type === 'popup_closed' ? 'Google sign-in was closed.' : 'Google sign-in failed.')),
      });
      // once linked, Google continues by itself with the shop account: no account list again
      client.requestAccessToken({ prompt: linked ? '' : 'select_account', login_hint: SHOP_ACCOUNT });
    });
  },

  async folder(at: string): Promise<string> {
    if (folderId) return folderId;
    const q = encodeURIComponent(`name='${FOLDER}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
    const found = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)`, { headers: { Authorization: `Bearer ${at}` } }).then((r) => r.json());
    if (found.files?.[0]?.id) return (folderId = found.files[0].id);
    const made = await fetch('https://www.googleapis.com/drive/v3/files', {
      method: 'POST', headers: { Authorization: `Bearer ${at}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: FOLDER, mimeType: 'application/vnd.google-apps.folder' }),
    }).then((r) => r.json());
    if (!made.id) throw new Error('Could not make the Drive folder.');
    return (folderId = made.id);
  },

  /** Returns the Drive file id. */
  async upload(clientId: string, blob: Blob, name: string): Promise<string> {
    const at = await this.accessToken(clientId);
    const parent = await this.folder(at);
    const meta = { name, parents: [parent] };
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
    form.append('file', blob);
    const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { Authorization: `Bearer ${at}` }, body: form });
    const file = await res.json();
    if (!file.id) throw new Error(file.error?.message || 'Upload to Drive failed.');
    await fetch(`https://www.googleapis.com/drive/v3/files/${file.id}/permissions`, {
      method: 'POST', headers: { Authorization: `Bearer ${at}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'reader', type: 'anyone' }),
    });
    return file.id;
  },

  /** Downloads a video this app saved earlier. */
  async download(clientId: string, fileId: string): Promise<Blob> {
    const at = await this.accessToken(clientId);
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, { headers: { Authorization: `Bearer ${at}` } });
    if (!res.ok) throw new Error('Could not get the video from Drive.');
    return res.blob();
  },
};

export const driveLink = (fileId: string) => `https://drive.google.com/file/d/${fileId}/view`;
