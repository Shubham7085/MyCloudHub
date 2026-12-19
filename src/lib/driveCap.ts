// Drive fill cap: uploads never push a drive to/over 90% used.
export const DRIVE_FILL_CAP = 0.9;
export interface CapDrive { id: string; used_space: number; total_space: number; email?: string; name?: string }
export const drivePct = (d: CapDrive, extraBytes = 0) =>
  d.total_space > 0 ? ((d.used_space || 0) + extraBytes) / d.total_space : 1;
export const isOverCap = (d: CapDrive, extraBytes = 0) => drivePct(d, extraBytes) >= DRIVE_FILL_CAP;
// Eligible if the file still keeps the drive under 90%. Preferred drive
// first when eligible; otherwise the drive with most headroom under the cap.
export function pickUploadDrive<T extends CapDrive>(
  drives: T[], fileSize: number, reserved: Map<string, number>, preferredId?: string,
): T | null {
  const eligible = drives.filter(d => d.total_space > 0 &&
    (d.used_space || 0) + (reserved.get(d.id) || 0) + fileSize < d.total_space * DRIVE_FILL_CAP);
  if (!eligible.length) return null;
  const pref = eligible.find(d => d.id === preferredId);
  if (pref) return pref;
  return eligible.sort((a, b) =>
    (b.total_space * DRIVE_FILL_CAP - (b.used_space || 0) - (reserved.get(b.id) || 0)) -
    (a.total_space * DRIVE_FILL_CAP - (a.used_space || 0) - (reserved.get(a.id) || 0)))[0];
}
