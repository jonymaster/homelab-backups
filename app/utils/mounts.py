import os
import re

MOUNTINFO = "/proc/self/mountinfo"
NETWORK_FSTYPES = {"nfs", "nfs4", "cifs", "smb3", "smbfs", "sshfs", "fuse.sshfs", "glusterfs", "ceph"}
UNKNOWN = {"mount_point": "/", "fstype": "unknown", "source": "", "network": False}
OCTAL_ESCAPE = re.compile(r"\\([0-7]{3})")


def unescape(value: str) -> str:
    return OCTAL_ESCAPE.sub(lambda m: chr(int(m.group(1), 8)), value)


def existing_ancestor(path: str) -> str:
    path = os.path.realpath(path)
    while not os.path.exists(path) and path != os.path.dirname(path):
        path = os.path.dirname(path)
    return path


def mount_info(path: str, mountinfo: str | None = None) -> dict:
    """Mount holding `path` (or its nearest existing ancestor), from /proc/self/mountinfo."""
    try:
        with open(mountinfo or MOUNTINFO) as f:
            lines = f.read().splitlines()
    except OSError:
        return dict(UNKNOWN)

    target = existing_ancestor(path)
    best = None
    for line in lines:
        # id parent major:minor root mount_point options [optional...] - fstype source super_options
        fields, sep, tail = line.partition(" - ")
        fields, tail = fields.split(), tail.split()
        if not sep or len(fields) < 5 or len(tail) < 2:
            continue
        mount_point = unescape(fields[4])
        inside = (target == mount_point or mount_point == "/"
                  or target.startswith(mount_point.rstrip("/") + "/"))
        # Later entries overmount earlier ones at the same mount point.
        if inside and (best is None or len(mount_point) >= len(best["mount_point"])):
            best = {"mount_point": mount_point, "fstype": tail[0], "source": unescape(tail[1]),
                    "network": tail[0] in NETWORK_FSTYPES}
    return best or dict(UNKNOWN)
