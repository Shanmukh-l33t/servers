// edit_file used to run a full line diff of the file twice per call (#6011):
// createUnifiedDiff diffed the normalized content for the returned patch, and
// carryLineBreaks diffed the same pair again to carry line endings. The patch
// is now computed once and its hunks carry the endings, so one call runs one
// line diff. These tests count the line-diff entry points of "diff" rather
// than timing anything.

import fs from "fs/promises";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as diff from "diff";
import {
  call,
  connect,
  makeTempDir,
  quietStderr,
  textOf,
  type Connected,
} from "./helpers.js";

vi.mock("diff", async (importOriginal) => {
  const actual = await importOriginal<typeof import("diff")>();
  return {
    ...actual,
    diffLines: vi.fn(actual.diffLines),
    structuredPatch: vi.fn(actual.structuredPatch),
    createTwoFilesPatch: vi.fn(actual.createTwoFilesPatch),
  };
});

function lineDiffs(): number {
  return (
    vi.mocked(diff.diffLines).mock.calls.length +
    vi.mocked(diff.structuredPatch).mock.calls.length +
    vi.mocked(diff.createTwoFilesPatch).mock.calls.length
  );
}

describe("edit_file runs one line diff per call", () => {
  let dir: string;
  let conn: Connected;
  let file: string;

  beforeEach(async () => {
    quietStderr();
    dir = await makeTempDir("mcp-fs-edit-single-diff-");
    conn = await connect([dir]);
    file = path.join(dir, "file.txt");
    vi.mocked(diff.diffLines).mockClear();
    vi.mocked(diff.structuredPatch).mockClear();
    vi.mocked(diff.createTwoFilesPatch).mockClear();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await conn.close();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("diffs once and keeps a CRLF file's endings and returned diff", async () => {
    await fs.writeFile(file, "a\r\nb\r\nc\r\n");
    const result = await call(conn.client, "edit_file", {
      path: file,
      edits: [{ oldText: "b", newText: "B" }],
    });
    expect(result.isError).toBeFalsy();
    expect(textOf(result)).toContain("-b\n+B\n");
    expect(await fs.readFile(file, "utf-8")).toBe("a\r\nB\r\nc\r\n");
    expect(lineDiffs()).toBe(1);
  });

  it("diffs once for multiple edits and keeps no trailing newline", async () => {
    await fs.writeFile(file, "a\nb\nc");
    const result = await call(conn.client, "edit_file", {
      path: file,
      edits: [
        { oldText: "a", newText: "A" },
        { oldText: "c", newText: "C" },
      ],
    });
    expect(result.isError).toBeFalsy();
    expect(textOf(result)).toContain("-a\n+A\n");
    expect(textOf(result)).toContain(
      "-c\n\\ No newline at end of file\n+C\n\\ No newline at end of file\n",
    );
    expect(await fs.readFile(file, "utf-8")).toBe("A\nb\nC");
    expect(lineDiffs()).toBe(1);
  });

  it("runs no diff when an edit does not match", async () => {
    await fs.writeFile(file, "a\nb\n");
    const result = await call(conn.client, "edit_file", {
      path: file,
      edits: [{ oldText: "missing", newText: "x" }],
    });
    expect(result.isError).toBe(true);
    expect(await fs.readFile(file, "utf-8")).toBe("a\nb\n");
    expect(lineDiffs()).toBe(0);
  });

  it("diffs once on a dry run", async () => {
    await fs.writeFile(file, "line1\nline2\nline3\n");
    const result = await call(conn.client, "edit_file", {
      path: file,
      edits: [{ oldText: "line2\n", newText: "changed\n" }],
      dryRun: true,
    });
    expect(result.isError).toBeFalsy();
    expect(textOf(result)).toContain("-line2\n+changed\n");
    expect(await fs.readFile(file, "utf-8")).toBe("line1\nline2\nline3\n");
    expect(lineDiffs()).toBe(1);
  });
});
