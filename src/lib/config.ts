import { join } from "node:path";

export * from "./constants";

export function dataDir(): string {
  return process.env.DATA_DIR ?? join(process.cwd(), "data");
}

export function bookDir(bookId: string): string {
  return join(dataDir(), "books", bookId);
}
