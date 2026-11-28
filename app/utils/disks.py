import os
import shutil

from db.session import SessionLocal
from models.models import BackupJob
from utils.mounts import mount_info


def disk_usage():
    """One entry per distinct mount among DISK_PATHS and job destinations, with the jobs stored on it."""
    with SessionLocal() as db:
        jobs = db.query(BackupJob.name, BackupJob.destination).order_by(BackupJob.id).all()
    paths = [path.strip() for path in os.getenv("DISK_PATHS", "/app/destination").split(",") if path.strip()]
    disks = {}
    for path in paths + [destination for _, destination in jobs]:
        info = mount_info(path)
        if info["mount_point"] in disks:
            continue
        try:
            usage = shutil.disk_usage(path)
        except OSError:
            continue
        disks[info["mount_point"]] = {"path": info["mount_point"], **info, "total_bytes": usage.total,
                                      "used_bytes": usage.used, "free_bytes": usage.free, "jobs": []}
    for name, destination in jobs:
        disk = disks.get(mount_info(destination)["mount_point"])
        if disk:
            disk["jobs"].append(name)
    return list(disks.values())
