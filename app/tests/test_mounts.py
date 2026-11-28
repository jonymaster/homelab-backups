import errno
import os
import subprocess
from unittest.mock import patch

import pytest

from conftest import job_payload
from models.models import BackupJob, BackupResult, NotificationChannel
from routes import filesystem
from utils.backup_utils import execute_backup
from utils.disks import disk_usage
from utils.mounts import mount_info

NFS = ("nfs4", "nas:/export/backups")


# mount_info

def test_longest_prefix_and_octal_escapes(tmp_path, mountinfo):
    share = tmp_path / "my share"
    (share / "immich").mkdir(parents=True)
    mountinfo(("/", "overlay", "overlay"), (str(tmp_path), "ext4", "/dev/sda1"),
              (str(share), "nfs4", "nas:/export/back ups"))
    assert mount_info(str(share / "immich")) == {
        "mount_point": str(share), "fstype": "nfs4", "source": "nas:/export/back ups", "network": True}
    assert mount_info(str(tmp_path / "other"))["fstype"] == "ext4"
    # Sibling with the same prefix is not inside the share.
    assert mount_info(str(tmp_path / "my shareX"))["mount_point"] == str(tmp_path)
    assert mount_info("/")["fstype"] == "overlay"


def test_missing_path_uses_nearest_existing_ancestor(tmp_path, mountinfo):
    mountinfo(("/", "overlay", "overlay"), (str(tmp_path), "cifs", "//nas/backups"))
    info = mount_info(str(tmp_path / "not" / "yet" / "created"))
    assert info["mount_point"] == str(tmp_path)
    assert info["network"] is True


def test_later_entry_overmounts(tmp_path, mountinfo):
    mountinfo(("/", "overlay", "overlay"), (str(tmp_path), "ext4", "/dev/sda1"), (str(tmp_path), "nfs", "nas:/x"))
    assert mount_info(str(tmp_path))["fstype"] == "nfs"


def test_unreadable_mountinfo_falls_back(tmp_path):
    assert mount_info(str(tmp_path), mountinfo=str(tmp_path / "missing")) == {
        "mount_point": "/", "fstype": "unknown", "source": "", "network": False}


# /path-info

@pytest.fixture
def allowed(tmp_path, monkeypatch, mountinfo):
    root = tmp_path / "destination"
    root.mkdir()
    monkeypatch.setattr(filesystem, "ALLOWED_ROOTS", [str(root)])
    mountinfo(("/", "overlay", "overlay"), (str(root), *NFS))
    return root


def test_path_info(client, allowed):
    info = client.get("/path-info", params={"path": str(allowed / "immich")}).json()
    assert {k: v for k, v in info.items() if k not in ("free_bytes", "total_bytes")} == {
        "path": str(allowed / "immich"), "exists": False, "mount_point": str(allowed), "fstype": "nfs4",
        "source": "nas:/export/backups", "network": True, "writable": True, "error": None}
    assert info["total_bytes"] > 0
    assert os.listdir(allowed) == []
    assert client.get("/path-info/", params={"path": str(allowed)}).json()["exists"] is True


def test_path_info_forbidden(client, allowed, tmp_path):
    assert client.get("/path-info", params={"path": str(tmp_path)}).status_code == 403
    assert client.get("/path-info", params={"path": "/etc"}).status_code == 403


def test_path_info_not_writable_on_nfs(client, allowed):
    denied = PermissionError(errno.EACCES, "Permission denied")
    with patch("routes.filesystem.tempfile.NamedTemporaryFile", side_effect=denied):
        info = client.get("/path-info", params={"path": str(allowed)}).json()
    assert info["writable"] is False
    assert info["error"] == f"Permission denied. {filesystem.ROOT_SQUASH_HINT}"


def test_path_info_not_writable_locally(client, allowed, mountinfo):
    mountinfo(("/", "ext4", "/dev/sda1"))
    with patch("routes.filesystem.tempfile.NamedTemporaryFile", side_effect=OSError(errno.EROFS, "Read-only file system")):
        info = client.get("/path-info", params={"path": str(allowed)}).json()
    assert (info["writable"], info["error"]) == (False, "Read-only file system")


# Guard

def make_job(db, destination, fstype=None, source=None):
    job = BackupJob(name="photos", source="/src", destination=str(destination), schedule="0 2 * * *",
                    destination_fstype=fstype, destination_source=source)
    db.add(job)
    db.commit()
    return job.id


def run(job_id):
    with patch("utils.backup_utils.subprocess.run") as rdiff, patch("utils.backup_utils.dispatch_run") as dispatch:
        rdiff.return_value.stdout = "ok"
        status, message = execute_backup(job_id)
    return status, message, rdiff, dispatch


def test_guard_blocks_on_mount_mismatch(db, tmp_path, mountinfo):
    mountinfo(("/", "ext4", "/dev/sda1"))
    job_id = make_job(db, tmp_path, *NFS)
    status, message, rdiff, dispatch = run(job_id)
    assert (status, message) == ("failed", "Destination not mounted as expected")
    rdiff.assert_not_called()
    result = db.query(BackupResult).one()
    dispatch.assert_called_once_with(result.id)
    assert (result.status, result.result) == ("failed", "Destination not mounted as expected")
    assert "Expected: nfs4 nas:/export/backups" in result.log
    assert "Found: ext4 /dev/sda1" in result.log
    assert "accept the new location on the job page" in result.log


def test_guard_blocked_run_notifies(db, tmp_path, mountinfo):
    mountinfo(("/", "ext4", "/dev/sda1"))
    job_id = make_job(db, tmp_path, *NFS)
    db.add(NotificationChannel(name="Hook", type="apprise", enabled=True, config={"url": "json://localhost/x"}))
    db.commit()
    with patch("utils.backup_utils.subprocess.run") as rdiff, patch("utils.notifications.send") as send:
        send.return_value = None
        execute_backup(job_id)
    rdiff.assert_not_called()
    assert send.call_args.args[1] == "photos: backup failed"


def test_guard_blocks_when_repository_missing_after_success(db, tmp_path, mountinfo):
    mountinfo(("/", "ext4", "/dev/sda1"))
    job_id = make_job(db, tmp_path, "ext4", "/dev/sda1")
    status, message, rdiff, _ = run(job_id)
    assert (status, message) == ("failed", "Backup data missing at destination")
    rdiff.assert_not_called()
    assert "probably not mounted" in db.query(BackupResult).filter_by(status="failed").one().log

    (tmp_path / "rdiff-backup-data").mkdir()
    assert run(job_id)[0] == "success"


def test_first_success_records_mount(db, tmp_path, mountinfo):
    mountinfo(("/", "overlay", "overlay"), (str(tmp_path), *NFS))
    job_id = make_job(db, tmp_path)
    assert run(job_id)[0] == "success"
    db.expire_all()
    job = db.get(BackupJob, job_id)
    assert (job.destination_fstype, job.destination_source) == NFS


def test_failed_run_does_not_record_mount(db, tmp_path, mountinfo):
    job_id = make_job(db, tmp_path)
    with patch("utils.backup_utils.subprocess.run", side_effect=subprocess.CalledProcessError(1, "x", output="")):
        execute_backup(job_id)
    db.expire_all()
    assert db.get(BackupJob, job_id).destination_fstype is None


# API

def test_destination_mount_in_job_and_cleared_on_destination_change(client, db, mountinfo):
    job = client.post("/jobs", json=job_payload()).json()
    assert job["destination_mount"] is None
    db.query(BackupJob).update({"destination_fstype": NFS[0], "destination_source": NFS[1]})
    db.commit()
    assert client.get(f"/jobs/{job['id']}").json()["destination_mount"] == {"fstype": NFS[0], "source": NFS[1]}

    same = client.put(f"/jobs/{job['id']}", json=job_payload(schedule="0 3 * * *")).json()
    assert same["destination_mount"] == {"fstype": NFS[0], "source": NFS[1]}
    moved = client.put(f"/jobs/{job['id']}", json=job_payload(destination="/app/destination/other")).json()
    assert moved["destination_mount"] is None


def test_new_destination_runs_after_earlier_successes(client, db, tmp_path, mountinfo):
    old, new = tmp_path / "old", tmp_path / "new"
    (old / "rdiff-backup-data").mkdir(parents=True)
    job = client.post("/jobs", json=job_payload(destination=str(old))).json()
    assert run(job["id"])[0] == "success"
    db.expire_all()
    assert db.get(BackupJob, job["id"]).destination_fstype is not None

    client.put(f"/jobs/{job['id']}", json=job_payload(destination=str(new)))
    status, _, rdiff, _ = run(job["id"])
    assert status == "success"
    assert rdiff.call_args_list[0].args[0][3] == "backup"


def test_accept_empty_location_clears_mount(client, db, tmp_path, mountinfo):
    mountinfo(("/", "ext4", "/dev/sda1"))
    job_id = make_job(db, tmp_path, *NFS)
    assert client.post(f"/jobs/{job_id}/accept-destination").json()["destination_mount"] is None
    status, _, rdiff, _ = run(job_id)
    assert status == "success"
    rdiff.assert_called_once()
    db.expire_all()
    assert db.get(BackupJob, job_id).destination_fstype == "ext4"


def test_accept_destination(client, db, tmp_path, mountinfo):
    mountinfo(("/", "overlay", "overlay"), (str(tmp_path), "ext4", "/dev/sdb1"))
    (tmp_path / "rdiff-backup-data").mkdir()
    job_id = make_job(db, tmp_path, *NFS)
    job = client.post(f"/jobs/{job_id}/accept-destination").json()
    assert job["destination_mount"] == {"fstype": "ext4", "source": "/dev/sdb1"}
    assert client.post(f"/jobs/{job_id}/accept-destination/").status_code == 200
    assert client.post("/jobs/999/accept-destination").status_code == 404
    assert run(job_id)[0] == "success"


# Disks

def test_disk_usage_dedupes_mounts_and_lists_jobs(db, tmp_path, monkeypatch, mountinfo):
    nas, local = tmp_path / "nas", tmp_path / "local"
    (nas / "a").mkdir(parents=True)
    (local / "c").mkdir(parents=True)
    mountinfo(("/", "overlay", "overlay"), (str(nas), *NFS), (str(local), "ext4", "/dev/sda1"))
    monkeypatch.setenv("DISK_PATHS", f"{nas}, {nas / 'a'}, /nonexistent")
    for name, destination in (("a", nas / "a"), ("b", nas / "b"), ("c", local / "c")):
        db.add(BackupJob(name=name, source="/s", destination=str(destination), schedule="0 2 * * *"))
    db.commit()

    disks = disk_usage()
    assert [(d["path"], d["mount_point"], d["fstype"], d["source"], d["network"], d["jobs"]) for d in disks] == [
        (str(nas), str(nas), "nfs4", "nas:/export/backups", True, ["a", "b"]),
        (str(local), str(local), "ext4", "/dev/sda1", False, ["c"]),
    ]
    assert all(d["total_bytes"] > 0 for d in disks)
