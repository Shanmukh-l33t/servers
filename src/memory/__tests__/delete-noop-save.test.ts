// A delete that matches nothing must not touch the disk (#5865): it creates no
// memory file when none exists, and does not replace an existing one. The save
// is a temp-file rename, so a rewrite swaps the inode; a hard link keeps the old
// inode alive, which stops the filesystem handing it to the new file.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "fs";
import { KnowledgeGraphManager } from "../index.js";
import { makeTempGraph } from "./helpers.js";

describe("deletes that match nothing do not save the graph (#5865)", () => {
  let dir: string;
  let filePath: string;
  let cleanup: () => Promise<void>;
  let manager: KnowledgeGraphManager;

  beforeEach(async () => {
    ({ dir, filePath, cleanup } = await makeTempGraph());
    manager = new KnowledgeGraphManager(filePath);
  });

  afterEach(async () => {
    await cleanup();
  });

  const ghostObservation = [
    { entityName: "Ghost", observations: ["nonexistent"] },
  ];
  // True while filePath is still the file it was when pinFile ran.
  const pinFile = async () => {
    await fs.link(filePath, `${filePath}.pin`);
    return async () =>
      (await fs.stat(filePath)).ino === (await fs.stat(`${filePath}.pin`)).ino;
  };

  const ghostRelation = [{ from: "GhostA", to: "GhostB", relationType: "REL" }];

  describe("when the memory file does not exist", () => {
    it("deleteObservations creates no file", async () => {
      const result = await manager.deleteObservations(ghostObservation);
      expect(result).toEqual({ deletedCount: 0, missingEntities: ["Ghost"] });
      expect(await fs.readdir(dir)).toEqual([]);
    });

    it("deleteRelations creates no file", async () => {
      const result = await manager.deleteRelations(ghostRelation);
      expect(result).toEqual({ deletedCount: 0 });
      expect(await fs.readdir(dir)).toEqual([]);
    });
  });

  describe("when the memory file exists", () => {
    beforeEach(async () => {
      await manager.createEntities([
        { name: "Alice", entityType: "person", observations: ["likes tea"] },
        { name: "Bob", entityType: "person", observations: [] },
      ]);
      await manager.createRelations([
        { from: "Alice", to: "Bob", relationType: "knows" },
      ]);
    });

    it("deleteObservations leaves the file in place", async () => {
      const unchanged = await pinFile();
      const result = await manager.deleteObservations([
        ...ghostObservation,
        { entityName: "Alice", observations: ["likes coffee"] },
      ]);
      expect(result.deletedCount).toBe(0);
      expect(await unchanged()).toBe(true);
    });

    it("deleteRelations leaves the file in place", async () => {
      const unchanged = await pinFile();
      const result = await manager.deleteRelations([
        ...ghostRelation,
        { from: "Alice", to: "Bob", relationType: "likes" },
      ]);
      expect(result.deletedCount).toBe(0);
      expect(await unchanged()).toBe(true);
    });

    it("a delete that matches something still saves", async () => {
      const unchanged = await pinFile();
      await manager.deleteObservations([
        ...ghostObservation,
        { entityName: "Alice", observations: ["likes tea"] },
      ]);
      await manager.deleteRelations([
        { from: "Alice", to: "Bob", relationType: "knows" },
      ]);
      expect(await unchanged()).toBe(false);
      const graph = await manager.readGraph();
      expect(graph.entities[0].observations).toEqual([]);
      expect(graph.relations).toEqual([]);
    });
  });
});
