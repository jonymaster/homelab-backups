import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MOUNT_MISMATCH,
  fsName,
  isMountMismatch,
  isNetworkFs,
  mountSummary,
  mountTarget,
  sameMount,
} from "./mounts.ts";

test("fsName names network shares and keeps local types", () => {
  assert.equal(fsName("nfs4"), "NFS");
  assert.equal(fsName("nfs"), "NFS");
  assert.equal(fsName("cifs"), "SMB");
  assert.equal(fsName("smb3"), "SMB");
  assert.equal(fsName("fuse.sshfs"), "SSHFS");
  assert.equal(fsName("ext4"), "ext4");
  assert.equal(fsName("unknown"), "Unknown");
  assert.equal(fsName(""), "Unknown");
});

test("isNetworkFs", () => {
  assert.equal(isNetworkFs("nfs4"), true);
  assert.equal(isNetworkFs("NFS4"), true);
  assert.equal(isNetworkFs("ext4"), false);
  assert.equal(isNetworkFs("unknown"), false);
});

test("mountSummary", () => {
  assert.equal(
    mountSummary(
      { fstype: "nfs4", source: "nas:/export/backups", network: true },
      1_200_000_000_000
    ),
    "NFS · nas:/export/backups · 1.2 TB free"
  );
  assert.equal(
    mountSummary({ fstype: "ext4", source: "/dev/sda1", network: false }),
    "Local disk · ext4"
  );
  // Without a network flag the type decides.
  assert.equal(mountSummary({ fstype: "cifs", source: "//nas/b" }), "SMB · //nas/b");
  assert.equal(
    mountSummary({ fstype: "unknown", source: "", network: false }, 40e9),
    "Unknown filesystem · 40 GB free"
  );
  assert.equal(
    mountSummary({ fstype: "nfs", source: "", network: true }, null),
    "NFS"
  );
});

test("mountTarget and sameMount", () => {
  const nas = { fstype: "nfs4", source: "nas:/export/backups" };
  assert.equal(mountTarget(nas), "nfs4 nas:/export/backups");
  assert.equal(mountTarget({ fstype: "ext4", source: "" }), "ext4");
  assert.equal(sameMount(nas, { ...nas }), true);
  assert.equal(sameMount(nas, { ...nas, source: "/dev/sda1" }), false);
});

test("isMountMismatch only for failed guard runs", () => {
  assert.equal(isMountMismatch({ status: "failed", result: MOUNT_MISMATCH }), true);
  assert.equal(isMountMismatch({ status: "success", result: MOUNT_MISMATCH }), false);
  assert.equal(
    isMountMismatch({ status: "failed", result: "Backup data missing at destination" }),
    false
  );
  assert.equal(isMountMismatch({ status: "failed", result: null }), false);
});
