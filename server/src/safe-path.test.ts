import { describe, expect, it } from "vitest";
import { safeRelativePath } from "./safe-path";

describe("safeRelativePath", () => {
  it("accepts normal paths", () => {
    expect(safeRelativePath("/")).toBe("");
    expect(safeRelativePath("/tell")).toBe("tell");
    expect(safeRelativePath("/assets/app.js")).toBe("assets/app.js");
    expect(safeRelativePath("/foo/./bar")).toBe("foo/bar");
  });

  it("rejects traversal, encoding tricks, and dotfiles", () => {
    expect(safeRelativePath("/../secret.txt")).toBeNull();
    expect(safeRelativePath("/foo/../../secret.txt")).toBeNull();
    expect(safeRelativePath("/%2e%2e/secret.txt")).toBeNull();
    expect(safeRelativePath("/%2e%2e%2fsecret.txt")).toBeNull();
    expect(safeRelativePath("/..%2f..%2fsecret.txt")).toBeNull();
    expect(safeRelativePath("/assets/..%2f..%2fsecret.txt")).toBeNull();
    expect(safeRelativePath("/%5c..%5csecret.txt")).toBeNull();
    expect(safeRelativePath("/foo%00bar")).toBeNull();
    expect(safeRelativePath("/%")).toBeNull();
    expect(safeRelativePath("/.env")).toBeNull();
    expect(safeRelativePath("/.git/config")).toBeNull();
    expect(safeRelativePath("secret.txt")).toBeNull();
  });
});
