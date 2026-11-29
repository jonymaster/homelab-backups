import type { MountInfo, RecordedMount, Run } from "./api.ts";
import { formatBytes } from "./format.ts";

/** Run result written when the destination is on a different mount than recorded. */
export const MOUNT_MISMATCH = "Destination not mounted as expected";

const NETWORK_NAMES: Record<string, string> = {
  nfs: "NFS",
  nfs4: "NFS",
  cifs: "SMB",
  smb3: "SMB",
  smbfs: "SMB",
  sshfs: "SSHFS",
  "fuse.sshfs": "SSHFS",
  glusterfs: "GlusterFS",
  ceph: "Ceph",
};

export const isUnknownFs = (fstype: string) => !fstype || fstype === "unknown";

/** Mirrors the backend list, for recorded mounts that carry no `network` flag. */
export const isNetworkFs = (fstype: string) => fstype.toLowerCase() in NETWORK_NAMES;

/** "NFS" for network shares, the raw type ("ext4") for local disks. */
export function fsName(fstype: string): string {
  if (isUnknownFs(fstype)) return "Unknown";
  return NETWORK_NAMES[fstype.toLowerCase()] ?? fstype;
}

/**
 * One line describing where a path lives:
 * "NFS · nas:/export/backups · 1.2 TB free" or "Local disk · ext4 · 40 GB free".
 */
export function mountSummary(
  mount: Pick<MountInfo, "fstype" | "source"> & { network?: boolean },
  freeBytes?: number | null
): string {
  const network = mount.network ?? isNetworkFs(mount.fstype);
  const parts = isUnknownFs(mount.fstype)
    ? ["Unknown filesystem"]
    : network
      ? [fsName(mount.fstype), mount.source]
      : ["Local disk", mount.fstype];
  if (freeBytes !== null && freeBytes !== undefined && Number.isFinite(freeBytes)) {
    parts.push(`${formatBytes(freeBytes)} free`);
  }
  return parts.filter(Boolean).join(" · ");
}

/** "nfs4 nas:/export/backups", as the run log and confirm dialog name a mount. */
export const mountTarget = (mount: RecordedMount) =>
  [mount.fstype, mount.source].filter(Boolean).join(" ");

export const sameMount = (a: RecordedMount, b: RecordedMount) =>
  a.fstype === b.fstype && a.source === b.source;

export const isMountMismatch = (run: Pick<Run, "status" | "result">) =>
  run.status === "failed" && run.result === MOUNT_MISMATCH;
