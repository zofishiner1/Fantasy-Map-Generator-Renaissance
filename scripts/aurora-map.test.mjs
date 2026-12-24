import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, renameSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findAuroraMapFile, getAuroraMapPath } from "../build/aurora-map.ts";

test("выбирает карту независимо от имени и кодирует URL", () => {
  const dir = mkdtempSync(join(tmpdir(), "aurora-map-"));
  try {
    writeFileSync(join(dir, "Aurora 2026-12-24-19-47.map"), "map");
    writeFileSync(join(dir, "readme.txt"), "not a map");
    mkdirSync(join(dir, "folder.map"));
    assert.equal(findAuroraMapFile(dir), "Aurora 2026-12-24-19-47.map");
    assert.equal(getAuroraMapPath(dir), "MAP_AURORA/Aurora%202026-12-24-19-47.map");
    renameSync(join(dir, "Aurora 2026-12-24-19-47.map"), join(dir, "Аврора #1.MAP"));
    assert.equal(getAuroraMapPath(dir), "MAP_AURORA/%D0%90%D0%B2%D1%80%D0%BE%D1%80%D0%B0%20%231.MAP");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("не выбирает случайный файл при отсутствии карты или наличии нескольких", () => {
  const dir = mkdtempSync(join(tmpdir(), "aurora-map-"));
  try {
    assert.throws(() => findAuroraMapFile(dir), /found 0/);
    writeFileSync(join(dir, "a.map"), "a");
    writeFileSync(join(dir, "b.MAP"), "b");
    assert.throws(() => findAuroraMapFile(dir), /found 2/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
