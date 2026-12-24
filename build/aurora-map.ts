import { readdirSync } from "node:fs";

// В папке должна лежать одна карта. Имя не участвует в выборе.
export function findAuroraMapFile(directory: URL | string): string {
  const files = readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isFile() && /\.map$/i.test(entry.name))
    .map(entry => entry.name)
    .sort();

  if (files.length !== 1) {
    throw new Error(`MAP_AURORA: expected exactly one .map file, found ${files.length}${files.length ? ` (${files.join(", ")})` : ""}`);
  }
  return files[0];
}

// Кодируем имя целиком, чтобы пробелы, кириллица и # не ломали URL.
export function getAuroraMapPath(directory: URL | string): string {
  return `MAP_AURORA/${encodeURIComponent(findAuroraMapFile(directory))}`;
}
