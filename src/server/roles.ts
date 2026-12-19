import { db } from './db.js';
import { normalizeEmail, sha256 } from './security.js';

// ---- Role-based access control ----
// Roles: 'owner' (default, full access to own drives) and 'viewer'
// (read-only: an owner assigns a viewer by email; that account can then
// only VIEW the owner's photos and videos — no upload, delete, backup,
// share, download or settings change, enforced on the server).
// Assignments live in Firestore `roleAssignments`, one doc per
// owner+viewer pair. A viewer may be assigned by several owners.
export interface Access {
  role: 'owner' | 'viewer';
  ownerIds: string[]; // for viewers: accounts whose library they may view
  owners: { id: string; email: string; name: string }[];
}

const OWNER_ACCESS: Access = { role: 'owner', ownerIds: [], owners: [] };

// Short cache so media range requests do not hit Firestore every chunk.
// Assignment changes invalidate the local entry; other server instances
// pick the change up within the TTL.
const cache = new Map<string, { at: number; access: Access }>();
const TTL_MS = 10000;

export function invalidateAccessCache(email?: string) {
  if (email) cache.delete(normalizeEmail(email));
  else cache.clear();
}

export async function getAccess(userId: string, email: string | undefined): Promise<Access> {
  const norm = normalizeEmail(email);
  if (!norm) return OWNER_ACCESS;
  const hit = cache.get(norm);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.access;
  let access: Access = OWNER_ACCESS;
  try {
    const snap = await db.collection('roleAssignments')
      .where('viewer_email', '==', norm)
      .where('role', '==', 'viewer')
      .get();
    const rows = snap.docs.map(d => d.data()).filter((r: any) => r.owner_id && r.owner_id !== userId);
    if (rows.length) {
      access = {
        role: 'viewer',
        ownerIds: [...new Set(rows.map((r: any) => String(r.owner_id)))],
        owners: rows.map((r: any) => ({ id: String(r.owner_id), email: String(r.owner_email || ''), name: String(r.owner_name || '') })),
      };
    }
  } catch (e) {
    // Fail closed for data access is handled by ownership checks; on a
    // lookup error treat as owner of own (empty) library rather than
    // granting viewer access to someone else's drives.
    console.error('Role lookup failed:', e);
  }
  cache.set(norm, { at: Date.now(), access });
  return access;
}

export const isViewer = (access?: Access | null) => access?.role === 'viewer';

// May this account read files from a drive owned by `driveOwnerId`?
export function canReadDrive(access: Access | undefined, userId: string, driveOwnerId: string | undefined): boolean {
  if (!driveOwnerId) return false;
  if (isViewer(access)) return access!.ownerIds.includes(driveOwnerId);
  return driveOwnerId === userId;
}

// Drive record owner ids whose drives should be listed for this account.
export function readableOwnerIds(access: Access | undefined, userId: string): string[] {
  return isViewer(access) ? access!.ownerIds : [userId];
}

export const isMediaMime = (mime: unknown) => /^(image|video)\//.test(String(mime || ''));
export const isFolderMime = (mime: unknown) => String(mime || '') === 'application/vnd.google-apps.folder';

export const assignmentId = (ownerId: string, viewerEmail: string) =>
  sha256(`viewer:${ownerId}:${normalizeEmail(viewerEmail)}`);
