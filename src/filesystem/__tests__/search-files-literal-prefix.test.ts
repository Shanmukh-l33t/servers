// search_files matches the pattern as a glob, not as a .gitignore rule
// (#6013). minimatch treats a pattern starting with `#` as a comment (matching
// nothing) and one starting with `!` as a negation (matching every other
// file), so a request for a file literally named `#notes.md` or
// `!important.txt` could never return it.

import fs from "fs/promises";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Client } from "@modelcontextprotocol/client";
import {
  call,
  connect,
  makeTempDir,
  quietStderr,
  textOf,
  type Connected,
} from "./helpers.js";

let dir: string;
let conn: Connected;
let client: Client;

beforeEach(async () => {
  quietStderr();
  dir = await makeTempDir("mcp-fs-search-prefix-");
  await fs.mkdir(path.join(dir, "sub"), { recursive: true });
  for (const file of [
    "#notes.md",
    "!important.txt",
    "other.txt",
    "sub/#draft.md",
    "sub/!keep.txt",
  ]) {
    await fs.writeFile(path.join(dir, ...file.split("/")), "");
  }
  conn = await connect([dir]);
  client = conn.client;
});

afterEach(async () => {
  vi.restoreAllMocks();
  await conn.close();
  await fs.rm(dir, { recursive: true, force: true });
});

/** The search_files result as paths relative to `dir`, sorted. */
async function search(pattern: string): Promise<string[]> {
  const result = await call(client, "search_files", { path: dir, pattern });
  expect(result.isError).toBeFalsy();
  const text = textOf(result);
  if (text.startsWith("No matches found")) return [];
  return text
    .split("\n")
    .map((line) => path.relative(dir, line))
    .sort();
}

describe("search_files literal # and ! prefixes (#6013)", () => {
  it("matches a file whose name starts with #", async () => {
    expect(await search("#notes.md")).toEqual(["#notes.md"]);
  });

  it("matches a file whose name starts with !", async () => {
    expect(await search("!important.txt")).toEqual(["!important.txt"]);
  });

  it("matches a # or ! name at any depth with a leading **/", async () => {
    expect(await search("**/#*.md")).toEqual([
      "#notes.md",
      path.join("sub", "#draft.md"),
    ]);
    expect(await search("**/!*.txt")).toEqual([
      "!important.txt",
      path.join("sub", "!keep.txt"),
    ]);
  });

  it("matches # and ! wildcards as globs, not as comment or negation", async () => {
    expect(await search("#*")).toEqual(["#notes.md"]);
    expect(await search("!*")).toEqual(["!important.txt"]);
  });

  it("still matches ordinary names", async () => {
    expect(await search("other.txt")).toEqual(["other.txt"]);
  });
});
