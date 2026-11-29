import { tasks, type TaskName } from "@mentioned/core/contract";
import { describe, expect, it } from "vitest";
import { bodyCap, readCappedBody } from "./body";

describe("request body caps", () => {
  it("keeps every cap at or under the full pass and gives small tasks a small cap", () => {
    const names = Object.keys(tasks) as TaskName[];
    const full = bodyCap("fullStt");
    expect(bodyCap("status")).toBe(0);
    expect(bodyCap("medicineNormalise")).toBeLessThan(8_192);
    expect(bodyCap("liveStt")).toBeLessThan(full);
    for (const name of names) expect(bodyCap(name)).toBeLessThanOrEqual(full);
  });

  it("rejects a declared length over the cap without reading the stream", async () => {
    let read = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array([123]));
        controller.close();
      },
    });
    const request = {
      headers: new Headers({ "content-length": "8000000" }),
      get body() {
        return {
          getReader() {
            read = true;
            return stream.getReader();
          },
        };
      },
    } as unknown as Request;
    const result = await readCappedBody(request, bodyCap("medicineNormalise"));
    expect(result).toEqual({ ok: false, code: "too_large" });
    expect(read).toBe(false);
  });

  it("stops a stream that grows past the cap", async () => {
    const chunk = new Uint8Array(1000);
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(chunk);
      },
    });
    const request = { headers: new Headers({ "content-length": "10" }), body: stream } as Request;
    const result = await readCappedBody(request, 2500);
    expect(result).toEqual({ ok: false, code: "too_large" });
  });
});
