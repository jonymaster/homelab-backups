import { test } from "node:test";
import assert from "node:assert/strict";
import { folderNameError } from "./paths.ts";

test("folderNameError accepts a plain new name", () => {
  assert.equal(folderNameError("photos", ["music"]), null);
});

test("folderNameError rejects slashes, dot names and duplicates", () => {
  assert.match(folderNameError("a/b", [])!, /slashes/);
  assert.match(folderNameError(".cache", [])!, /dot/);
  assert.match(folderNameError("music", ["music"])!, /already exists/);
});
