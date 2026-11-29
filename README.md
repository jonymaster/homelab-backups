# Homelab Backups

Scheduled, versioned backups for your homelab, with a web UI that doesn't make you learn cron or rdiff-backup.

Pick a folder, pick where it goes, pick when. Homelab Backups runs [rdiff-backup](https://rdiff-backup.net/) on schedule, keeps every snapshot, and shows you what happened.

![Dashboard](docs/screenshots/dashboard.png)

## Features

- **Schedules in plain words**: hourly, daily, weekly or monthly presets with a live summary ("Every Mon and Thu at 03:00") and the next run times. Raw cron is still there for power users.
- **Folder browser**: choose source and destination by clicking through your folders. Each job gets its own destination, so jobs never overwrite each other.
- **Dashboard**: health of every job, 30-day run calendar, upcoming runs and free space on the backup disk.
- **Full run history**: every run with duration, files new/changed/deleted, data added and errors, paginated and filterable. Open a run to read or download its log.
- **Snapshots and retention**: every backup is an incremental rdiff-backup snapshot. Choose how long to keep them per job (7 days to forever).
- **Exclusions**: skip caches, temporary files, `node_modules` and trash folders with one click, or add your own patterns.
- **Notifications**: get told when a backup fails, recovers, misses its schedule or the disk is filling up, on ntfy, Gotify, Telegram, Discord, Slack, Pushover, email or any of 90+ [Apprise](https://github.com/caronc/apprise) services. Optional weekly summary.
- **Monitoring**: per-job ping URL for healthchecks.io or Uptime Kuma, optional Prometheus `/metrics`, disk warning level.
- **Settings and maintenance**: job defaults, 12h/24h clock, export and import of jobs and settings as YAML, database backup download, update check.
- **Safe by default**: one run per job at a time, jobs stuck after a crash are reset, failed runs are flagged, and jobs can be paused instead of deleted.
- **Homelab friendly**: two small images for amd64 and arm64, `PUID`/`PGID`, health checks, dark and light themes, works on a phone.

| | |
|---|---|
| ![Job overview](docs/screenshots/job-overview.png) | ![Run details](docs/screenshots/run-details.png) |
| ![Jobs](docs/screenshots/jobs.png) | ![New backup](docs/screenshots/new-job.png) |

## Quick start

1. Create a `docker-compose.yaml`:

    ```yaml
    services:
      backend:
        image: jonymaster/homelab-backups-backend:latest
        container_name: homelab-backups-backend
        volumes:
          - ${BACKUP_SOURCE}:/app/source:ro
          - ${BACKUP_DESTINATION}:/app/destination
          - ${APP_DB_PATH}:/app/data
        environment:
          - TZ=${TZ:-Etc/UTC}
          - PUID=${PUID:-1000}
          - PGID=${PGID:-1000}
        restart: unless-stopped

      frontend:
        image: jonymaster/homelab-backups-frontend:latest
        container_name: homelab-backups-frontend
        ports:
          - "3000:3000"
        depends_on:
          backend:
            condition: service_healthy
        restart: unless-stopped
    ```

2. Create a `.env` next to it:

    ```bash
    BACKUP_SOURCE=/srv/data              # what you want to back up (mounted read-only)
    BACKUP_DESTINATION=/mnt/usb/backups  # where backups go, ideally another disk
    APP_DB_PATH=/srv/homelab-backups     # app database
    TZ=Europe/Berlin                     # IANA name, used for schedules
    PUID=1000
    PGID=1000
    ```

3. Start it and open `http://<server>:3000`:

    ```bash
    docker compose up -d
    ```

Avoid mapping `/` as `BACKUP_SOURCE`; mount only what you want to back up.

## Configuration

| Variable | Default | Description |
|---|---|---|
| `BACKUP_SOURCE` | | Host folder to back up, mounted read-only at `/app/source`. |
| `BACKUP_DESTINATION` | | Host folder for backups, mounted at `/app/destination`. |
| `APP_DB_PATH` | | Host folder for the SQLite database. |
| `TZ` | `Etc/UTC` | Timezone for schedules and times, as an IANA name like `Asia/Tokyo`. Unknown names fall back to UTC. |
| `PUID` / `PGID` | `1000` | User the backups run as. `BACKUP_DESTINATION` must be writable by it. Use `0` to run as root, for example to back up files only root can read or to keep file ownership. |

Port 8686 (the API) is not published; the UI reaches it over the compose network.

## Backing up to a NAS (NFS/SMB)

The app never mounts anything itself. Give it a destination that is already a share, in one of two ways.

**Mount on the host and bind it.** Mount the share as usual, then point `BACKUP_DESTINATION` at it:

```bash
# /etc/fstab
nas:/export/backups  /mnt/nas/backups  nfs4  _netdev  0 0
```

```bash
BACKUP_DESTINATION=/mnt/nas/backups
```

The share must be mounted before Docker starts the container, or the container gets the empty folder underneath. `_netdev` makes the mount wait for the network; if it still comes up late, add a systemd drop-in for `docker.service` with `RequiresMountsFor=/mnt/nas/backups`.

**Or let Docker mount it.** Replace the destination bind with an NFS volume. Docker mounts it when the container starts and refuses to start if the share is unreachable, so ordering is not a concern:

```yaml
services:
  backend:
    volumes:
      - ${BACKUP_SOURCE}:/app/source:ro
      - nas-backups:/app/destination
      - ${APP_DB_PATH}:/app/data

volumes:
  nas-backups:
    driver: local
    driver_opts:
      type: nfs
      o: addr=192.168.1.10,nfsvers=4,rw
      device: ":/export/backups"
```

For SMB, use `type: cifs`, `device: "//nas/backups"` and `o: username=…,password=…,uid=1000,gid=1000`.

**Permissions.** NFS exports usually have `root_squash`, which maps root to `nobody`. Keep `PUID`/`PGID` set to the owner of the share (not `0`). The wizard checks that the destination is writable and shows the filesystem it is on, like `NFS · nas:/export/backups · 1.2 TB free`.

**If the share is not mounted.** After a job's first successful run, the app records which filesystem its destination is on. If a later run finds a different one (for example the local disk under an unmounted share), the run fails with "Destination not mounted as expected" and nothing is written. Mount the share and run again. If you moved the backups on purpose, open the job and choose **Accept current location**. Runs also stop with "Backup data missing at destination" when earlier backups are no longer there.

## Upgrading

Back up the database folder, then pull and restart:

```bash
cp -r /srv/homelab-backups /srv/homelab-backups.bak
docker compose pull && docker compose up -d
```

Database migrations run automatically on startup. Release notes list anything else to change: see [Releases](https://github.com/jonymaster/homelab-backups/releases).

## Development

Backend (FastAPI, Python 3.12):

```bash
cd app && pip install -r requirements-dev.txt
mkdir -p data && uvicorn main:app --reload --port 8686
pytest
```

Frontend (Next.js, Node 20+):

```bash
cd frontend && npm install
npm run dev
npm run lint && npm test
```

Full stack from source:

```bash
cp docker/.env.example docker/.env   # then edit
cd docker && docker compose up -d --build
```

## Roadmap

- Restore files from a snapshot
- Catch up on runs missed while the server was off
- Optional login
- Remote destinations over SSH

Contributions and ideas are welcome: open an issue or a pull request.

## License

MIT, see [LICENSE](LICENSE).
