// Private Vault client helpers. The unlock token lives only in
// sessionStorage (cleared when the tab/app closes) and expires server-side
// after 15 minutes.
const KEY = 'mch-vault-token';
export const getVaultToken = () => { try { return sessionStorage.getItem(KEY) || ''; } catch { return ''; } };
export const setVaultToken = (t: string) => { try { t ? sessionStorage.setItem(KEY, t) : sessionStorage.removeItem(KEY); } catch {} };
export const vaultHeaders = (): Record<string, string> => {
  const t = getVaultToken();
  return t ? { 'x-vault-token': t } : {};
};
export const vaultQuery = () => {
  const t = getVaultToken();
  return t ? `vt=${encodeURIComponent(t)}` : '';
};

export async function addToVault(file: any, driveId: string): Promise<{ ok: boolean; error?: string; code?: string }> {
  try {
    const r = await fetch('/api/drives/vault/items', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      body: JSON.stringify({
        driveId, fileId: file.id, name: file.name, mimeType: file.mimeType,
        size: file.size, modifiedTime: file.modifiedTime,
        thumbnailLink: file.thumbnailLink, webViewLink: file.webViewLink, driveName: file.driveName,
      }),
    });
    const d = await r.json().catch(() => ({}));
    return r.ok ? { ok: true } : { ok: false, error: d.error || 'Could not move to vault.', code: d.code };
  } catch { return { ok: false, error: 'Could not move to vault. Please try again.' }; }
}
