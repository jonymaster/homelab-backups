import errno
import os
import shutil
import tempfile
from fastapi import APIRouter, HTTPException
from utils.mounts import existing_ancestor, mount_info

router = APIRouter()

ALLOWED_ROOTS = [
    root.strip()
    for root in os.getenv("ALLOWED_ROOTS", "/app/source,/app/destination").split(",")
    if root.strip()
]

def is_allowed(path: str) -> bool:
    real = os.path.realpath(path)
    for root in ALLOWED_ROOTS:
        real_root = os.path.realpath(root)
        if real == real_root or real.startswith(real_root + os.sep):
            return True
    return False

@router.get("/list-directory")
def list_directory(path: str):
    if not is_allowed(path):
        raise HTTPException(status_code=403, detail="Path is outside the allowed directories")
    try:
        directories = [
            d for d in os.listdir(path)
            if os.path.isdir(os.path.join(path, d)) and not d.startswith('.')
        ]
        return {"directories": directories}
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Error listing directory: {str(e)}")


ROOT_SQUASH_HINT = "NFS root_squash maps root to nobody: set PUID/PGID to the owner of the share."

def check_writable(directory: str, network: bool) -> str | None:
    """Create and delete a temp file; returns an error message or None."""
    try:
        with tempfile.NamedTemporaryFile(dir=directory, prefix=".homelab-backups-"):
            pass
    except OSError as e:
        message = os.strerror(e.errno) if e.errno else "Cannot write to this folder"
        if network and e.errno in (errno.EACCES, errno.EPERM):
            message = f"{message}. {ROOT_SQUASH_HINT}"
        return message
    return None

@router.get("/path-info")
@router.get("/path-info/")
def path_info(path: str):
    real = os.path.realpath(path)
    if not any(real == root or real.startswith(root + os.sep)
               for root in map(os.path.realpath, ALLOWED_ROOTS)):
        raise HTTPException(status_code=403, detail="Path is outside the allowed directories")
    directory = existing_ancestor(real)
    info = mount_info(real)
    error = check_writable(directory, info["network"])
    try:
        usage = shutil.disk_usage(directory)
        free_bytes, total_bytes = usage.free, usage.total
    except OSError:
        free_bytes = total_bytes = None
    return {"path": path, "exists": os.path.exists(real), **info, "writable": error is None, "error": error,
            "free_bytes": free_bytes, "total_bytes": total_bytes}
