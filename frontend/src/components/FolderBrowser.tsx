"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronRightIcon,
  CornerLeftUpIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, api, errorMessage } from "@/lib/api";
import { isInside, trimSlash } from "@/utils/paths";
import { folderNameError } from "@/utils/paths";
import { FolderFsBadge } from "./Mount";

interface FolderBrowserProps {
  /** Folder whose subfolders are listed. */
  path: string;
  root: string;
  onNavigate: (path: string) => void;
  /** Accessible name for the folder list. */
  label: string;
  /** Show a "New folder" action that creates a subfolder and enters it. */
  allowCreate?: boolean;
}

/**
 * Lists subfolders of `path`; entering a folder reports it via `onNavigate`,
 * so the folder you are in is the one selected.
 */
export default function FolderBrowser({
  path,
  root,
  onNavigate,
  label,
  allowCreate = false,
}: FolderBrowserProps) {
  const current = isInside(trimSlash(path), root) ? trimSlash(path) : root;
  const { data, error, isPending } = useQuery({
    queryKey: ["directories", current],
    queryFn: () => api.listDirectory(current),
    select: (dirs) => [...dirs].sort((a, b) => a.localeCompare(b)),
    retry: false,
  });

  const crumbs = current.slice(root.length).split("/").filter(Boolean);
  const rootName = root.split("/").pop() ?? root;
  const goTo = (depth: number) =>
    onNavigate([root, ...crumbs.slice(0, depth)].join("/"));

  const client = useQueryClient();
  const [newName, setNewName] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: (path: string) => api.createDirectory(path),
    onSuccess: async (_, path) => {
      await client.invalidateQueries({ queryKey: ["directories"] });
      setNewName(null);
      onNavigate(path);
    },
  });
  const missing = error instanceof ApiError && error.status === 404;
  const nameError =
    newName === null || newName.trim() === ""
      ? null
      : folderNameError(newName.trim(), data ?? []);
  // Not a <form>: the browser sits inside the job wizard's form.
  const submitNew = () => {
    const name = newName?.trim() ?? "";
    if (name && !nameError) create.mutate(`${current}/${name}`);
  };
  const cancelNew = () => {
    setNewName(null);
    create.reset();
  };

  return (
    <div className="overflow-hidden rounded-lg border">
      <nav
        aria-label={`${label}: location`}
        className="flex flex-wrap items-center gap-1 bg-background px-2 py-1.5 font-mono text-xs text-muted-foreground"
      >
        <button
          type="button"
          onClick={() => goTo(0)}
          className="min-h-8 rounded px-1.5 text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:min-h-11"
        >
          {rootName}
        </button>
        {crumbs.map((name, i) => (
          <span key={`${name}-${i}`} className="flex items-center gap-1">
            <ChevronRightIcon className="size-3" aria-hidden />
            {i === crumbs.length - 1 ? (
              <span className="px-1.5 text-foreground" aria-current="location">
                {name}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => goTo(i + 1)}
                className="min-h-8 rounded px-1.5 text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:min-h-11"
              >
                {name}
              </button>
            )}
          </span>
        ))}
        <FolderFsBadge path={current} />
        {allowCreate && newName === null && !isPending && !error && (
          <button
            type="button"
            onClick={() => setNewName("")}
            className="ml-auto flex min-h-8 items-center gap-1.5 rounded px-1.5 font-sans text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:min-h-11"
          >
            <FolderPlusIcon className="size-3.5" aria-hidden />
            New folder
          </button>
        )}
      </nav>

      {newName !== null && (
        <div className="flex flex-col gap-1.5 border-t border-divider px-3 py-2.5">
          <div className="flex gap-2">
            <Input
              value={newName}
              onChange={(e) => {
                create.reset();
                setNewName(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  cancelNew();
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  submitNew();
                }
              }}
              placeholder="Folder name"
              aria-label={`New folder in ${current}`}
              aria-invalid={nameError !== null || create.isError}
              autoComplete="off"
              spellCheck={false}
              autoFocus
            />
            <Button
              type="button"
              onClick={submitNew}
              disabled={!newName.trim() || nameError !== null || create.isPending}
            >
              Create
            </Button>
            <Button type="button" variant="ghost" onClick={cancelNew}>
              Cancel
            </Button>
          </div>
          {(nameError || create.isError) && (
            <p role="alert" className="text-[13px] text-failed">
              {nameError ?? errorMessage(create.error)}
            </p>
          )}
        </div>
      )}

      <ul aria-label={label} className="max-h-64 overflow-y-auto">
        {crumbs.length > 0 && (
          <li>
            <button
              type="button"
              onClick={() => goTo(crumbs.length - 1)}
              className="flex min-h-11 w-full items-center gap-2.5 border-t border-divider px-3 text-left text-sm text-muted-foreground outline-none hover:bg-hover-row focus-visible:bg-hover-row focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
            >
              <CornerLeftUpIcon className="size-4" aria-hidden />
              Up one level
            </button>
          </li>
        )}
        {isPending ? (
          Array.from({ length: 3 }, (_, i) => (
            <li key={i} className="flex h-11 items-center border-t border-divider px-3">
              <Skeleton className="h-4 w-40" />
            </li>
          ))
        ) : missing ? (
          <li className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-divider px-3 py-2 text-sm text-muted-foreground">
            <FolderOpenIcon className="size-4" aria-hidden />
            This folder doesn&apos;t exist yet.
            {allowCreate && (
              <button
                type="button"
                onClick={() => create.mutate(current)}
                disabled={create.isPending}
                className="min-h-8 rounded px-1 text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:min-h-11"
              >
                Create it
              </button>
            )}
            {create.isError && newName === null && (
              <span role="alert" className="w-full text-[13px] text-failed">
                {errorMessage(create.error)}
              </span>
            )}
          </li>
        ) : error ? (
          <li
            role="alert"
            className="border-t border-divider px-3 py-3 text-sm text-failed"
          >
            {errorMessage(error)}
          </li>
        ) : data.length === 0 ? (
          <li className="flex items-center gap-2 border-t border-divider px-3 py-3 text-sm text-muted-foreground">
            <FolderOpenIcon className="size-4" aria-hidden />
            No subfolders here.
          </li>
        ) : (
          data.map((name) => (
            <li key={name}>
              <button
                type="button"
                onClick={() => onNavigate(`${current}/${name}`)}
                className="flex min-h-11 w-full items-center gap-2.5 border-t border-divider px-3 text-left text-sm outline-none hover:bg-hover-row focus-visible:bg-hover-row focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
              >
                <FolderIcon className="size-4 shrink-0 text-link" aria-hidden />
                <span className="truncate">{name}</span>
              </button>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}
