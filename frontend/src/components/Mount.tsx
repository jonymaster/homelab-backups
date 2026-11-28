"use client";

import { useEffect, useState } from "react";
import {
  CircleCheckIcon,
  HardDriveIcon,
  HelpCircleIcon,
  LoaderCircleIcon,
  NetworkIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { Job, MountInfo, RecordedMount } from "@/lib/api";
import {
  fsName,
  isNetworkFs,
  isUnknownFs,
  mountSummary,
  mountTarget,
  sameMount,
} from "@/lib/mounts";
import { useAcceptDestination, useJob, usePathInfo } from "@/lib/queries";
import { cn } from "@/lib/utils";

function fsIcon(fstype: string, network: boolean) {
  if (isUnknownFs(fstype)) return HelpCircleIcon;
  return network ? NetworkIcon : HardDriveIcon;
}

/** Quiet pill naming a filesystem: "NFS" with a network icon, or "ext4". */
export function FsBadge({
  fstype,
  network,
  className,
}: {
  fstype: string;
  network?: boolean;
  className?: string;
}) {
  const net = network ?? isNetworkFs(fstype);
  const Icon = fsIcon(fstype, net);
  return (
    <span
      className={cn(
        "inline-flex h-5 w-fit shrink-0 items-center gap-1 rounded-full border px-2 font-sans text-[11px] font-semibold whitespace-nowrap text-muted-foreground",
        net && "border-link/30 text-link",
        className
      )}
    >
      <Icon className="size-3" aria-hidden />
      {fsName(fstype)}
      {net && <span className="sr-only"> network share</span>}
    </span>
  );
}

/** Icon plus "NFS · nas:/export/backups · 1.2 TB free". */
export function MountLine({
  mount,
  freeBytes,
  className,
}: {
  mount: Pick<MountInfo, "fstype" | "source"> & { network?: boolean };
  freeBytes?: number | null;
  className?: string;
}) {
  const net = mount.network ?? isNetworkFs(mount.fstype);
  const Icon = fsIcon(mount.fstype, net);
  return (
    <span
      className={cn(
        "flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground",
        className
      )}
    >
      <Icon className={cn("size-3.5 shrink-0", net && "text-link")} aria-hidden />
      <span className="[overflow-wrap:anywhere]">{mountSummary(mount, freeBytes)}</span>
    </span>
  );
}

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

/**
 * Where a picked destination lives, how full it is, and a warning when the app
 * can't write there. The warning never blocks saving: the share may just not
 * be mounted yet.
 */
export function DestinationInfo({ path }: { path: string | null }) {
  const debounced = useDebounced(path, 300);
  const { data, error, isPlaceholderData } = usePathInfo(debounced);
  if (!path || error) return null;

  const total = data?.total_bytes ?? 0;
  const free = data?.free_bytes ?? 0;
  const used = total > 0 ? (total - free) / total : null;
  const low = used !== null && used > 0.9;

  return (
    <div
      aria-live="polite"
      aria-busy={!data || isPlaceholderData}
      className="flex flex-col gap-2.5 rounded-lg bg-raised p-3.5"
    >
      {!data ? (
        <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
          <LoaderCircleIcon className="size-3.5 animate-spin" aria-hidden />
          Checking the filesystem…
        </span>
      ) : (
        <>
          <div
            className={cn(
              "flex flex-wrap items-center justify-between gap-x-3 gap-y-1 transition-opacity",
              isPlaceholderData && "opacity-60"
            )}
          >
            <MountLine mount={data} freeBytes={data.free_bytes} className="text-foreground" />
            {used !== null && (
              <span className="text-[13px] text-muted-foreground tabular-nums">
                {Math.round(used * 100)}% used
              </span>
            )}
          </div>
          {used !== null && (
            <div
              role="img"
              aria-label={`${Math.round(used * 100)}% used`}
              className="h-2 overflow-hidden rounded bg-border"
            >
              <div
                className={cn("h-full", low ? "bg-stale" : "bg-primary")}
                style={{ width: `${Math.min(100, used * 100)}%` }}
              />
            </div>
          )}
          {low && (
            <span className="text-[13px] text-stale">
              Less than 10% free. Backups may fail when the disk fills up.
            </span>
          )}
          {!data.writable && !isPlaceholderData && (
            <div
              role="alert"
              className="flex gap-2 rounded-lg border border-failed/40 bg-failed/8 px-3 py-2.5 text-[13px] text-failed"
            >
              <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span className="flex flex-col gap-0.5">
                <span className="font-semibold">The app can&apos;t write to this folder.</span>
                {data.error && <span>{data.error}</span>}
              </span>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Filesystem of the folder a browser is in; nothing while it loads or fails. */
export function FolderFsBadge({ path }: { path: string }) {
  const { data } = usePathInfo(path);
  if (!data) return null;
  return (
    <span title={mountSummary(data, data.free_bytes)} className="ml-auto">
      <FsBadge fstype={data.fstype} network={data.network} />
    </span>
  );
}

/** Job header: the filesystem recorded for the destination. */
export function RecordedMountBadge({ mount }: { mount: RecordedMount | null }) {
  if (!mount) {
    return (
      <span className="font-sans text-xs text-muted-foreground">
        Filesystem recorded after the next successful run
      </span>
    );
  }
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <FsBadge fstype={mount.fstype} />
      {mount.source && (
        <span className="[overflow-wrap:anywhere] text-muted-foreground">{mount.source}</span>
      )}
    </span>
  );
}

function AcceptDialog({
  job,
  current,
  open,
  onOpenChange,
}: {
  job: Job;
  current: RecordedMount;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const accept = useAcceptDestination();
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Accept the current location?</AlertDialogTitle>
          <AlertDialogDescription>
            Future backups will go to{" "}
            <span className="font-mono text-xs break-all text-foreground">
              {mountTarget(current)}
            </span>
            . Only do this if you moved the backups on purpose; otherwise mount
            the share and run again.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={accept.isPending}
            onClick={(e) => {
              e.preventDefault();
              accept.mutate(job, { onSuccess: () => onOpenChange(false) });
            }}
          >
            {accept.isPending ? "Accepting…" : "Accept location"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * Shown for a run the mount guard blocked. It compares the recorded mount with
 * the current one, so it clears itself once the share is back or accepted.
 */
export function MountMismatchCallout({
  jobId,
  hideWhenResolved = false,
  className,
}: {
  jobId: number;
  /** Otherwise a resolved mismatch leaves a one-line note. */
  hideWhenResolved?: boolean;
  className?: string;
}) {
  const { data: job } = useJob(jobId);
  const { data: current } = usePathInfo(job?.destination ?? null);
  const [confirming, setConfirming] = useState(false);

  if (!job || !current) return null;
  const expected = job.destination_mount;
  if (!expected || sameMount(expected, current)) {
    if (hideWhenResolved) return null;
    return (
      <p
        className={cn(
          "flex items-center gap-1.5 text-[13px] text-muted-foreground",
          className
        )}
      >
        <CircleCheckIcon className="size-3.5 text-success" aria-hidden />
        The destination is mounted as expected now.
      </p>
    );
  }

  return (
    <section
      aria-labelledby={`mount-mismatch-${jobId}`}
      className={cn(
        "flex flex-col gap-3 rounded-lg border border-stale/40 bg-stale/8 p-4 text-sm",
        className
      )}
    >
      <div className="flex gap-2.5">
        <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-stale" aria-hidden />
        <div className="flex min-w-0 flex-col gap-2">
          <h3 id={`mount-mismatch-${jobId}`} className="font-semibold text-stale">
            Destination not mounted as expected
          </h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
            <dt className="text-muted-foreground">Expected</dt>
            <dd className="min-w-0">
              <MountLine mount={expected} className="text-foreground" />
            </dd>
            <dt className="text-muted-foreground">Found</dt>
            <dd className="min-w-0">
              <MountLine mount={current} className="text-foreground" />
            </dd>
          </dl>
          <p className="text-[13px] text-muted-foreground">
            The run stopped before writing anything, so backups don&apos;t land
            on the wrong disk. Check that the share is mounted, then run again. If you
            moved the backups on purpose, accept the new location.
          </p>
        </div>
      </div>
      <Button
        variant="outline"
        size="sm"
        className="self-start sm:ml-6.5"
        onClick={() => setConfirming(true)}
      >
        Accept current location
      </Button>
      <AcceptDialog
        job={job}
        current={current}
        open={confirming}
        onOpenChange={setConfirming}
      />
    </section>
  );
}
