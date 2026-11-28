import { describe, expect, it } from "vitest";
import { runAIPhase } from "./phase3AI";
import type { ClassificationValue, PipelineDataSource, PostProcessingConfig, UnifiedClassificationResult } from "./types";
import { parseBatchClassificationResult } from "../ai/aiFilteringClient";
import { parseResultError } from "./errorModel";

const config = { aiBatchSize: 4, aiImageResizeWidth: 768, aiImageResizeHeight: 432 } as PostProcessingConfig;

/** Files named after their verdict: `n1` is not_slide, `s1` slide, `e1` may_be_slide_edit. */
const verdict = (file: string): ClassificationValue =>
  file.startsWith("n") ? "not_slide" : file.startsWith("e") ? "may_be_slide_edit" : "slide";

function setup(opts: { tooLargeOver?: number } = {}) {
  const requests: string[][] = [];
  const trashed: string[] = [];
  const dataSource: PipelineDataSource = {
    readForPHash: async () => null,
    readForAI: async (file) => file,
    moveToTrash: async (file) => {
      trashed.push(file);
      return true;
    },
  };
  const answer = (files: string[]): UnifiedClassificationResult => {
    requests.push(files);
    if (opts.tooLargeOver !== undefined && files.length > opts.tooLargeOver) {
      return { success: false, error: "HTTP 413: Payload Too Large", errorKind: "bad_request" };
    }
    return { success: true, result: Object.fromEntries(files.map((f, i) => [`image_${i}`, verdict(f)])) };
  };
  const classifier = {
    classifySingleImage: async (image: string) => {
      const r = answer([image]);
      return r.success ? { success: true, result: { classification: r.result!.image_0 } } : { success: false, error: r.error, errorKind: r.errorKind };
    },
    classifyMultipleImages: async (images: string[]) => answer(images),
  };
  return { requests, trashed, dataSource, ctx: { classifier } };
}

describe("phase 3 in batches", () => {
  it("sends four images per request and a lone one on its own", async () => {
    const { requests, trashed, dataSource, ctx } = setup();
    const files = ["s1", "n1", "s2", "s3", "s4", "n2", "s5", "s6", "e1"];
    const result = await runAIPhase({ files, config }, dataSource, ctx, () => {});
    expect(requests.map((r) => r.length)).toEqual([4, 4, 1]);
    expect(result.aiNotSlide).toEqual(["n1", "n2"]);
    expect(result.aiMaybeSlideEdit).toEqual(["e1"]);
    expect(trashed).toEqual(["n1", "n2", "e1"]);
  });

  it("splits a batch that is too large into halves", async () => {
    const { requests, dataSource, ctx } = setup({ tooLargeOver: 2 });
    const result = await runAIPhase({ files: ["s1", "n1", "s2", "n2"], config }, dataSource, ctx, () => {});
    expect(requests.map((r) => r.length)).toEqual([4, 2, 2]);
    expect(result.aiNotSlide).toEqual(["n1", "n2"]);
    expect(result.failed).toEqual([]);
  });

  it("reports progress per batch", async () => {
    const { dataSource, ctx } = setup();
    const seen: Array<[number, number, number]> = [];
    await runAIPhase({ files: ["s1", "s2", "s3", "s4", "n1"], config }, dataSource, ctx, (s) =>
      seen.push([s.processed, s.batchesCompleted, s.batchesTotal]));
    expect(seen.at(-1)).toEqual([5, 2, 2]);
  });
});

describe("batch answers", () => {
  it("reads image_N keys and drops unknown values", () => {
    expect(parseBatchClassificationResult('ok {"image_0": "slide", "image_1": "nope", "image_2": "may_be_slide_edit"}')).toEqual({
      image_0: "slide",
      image_2: "may_be_slide_edit",
    });
    expect(parseBatchClassificationResult('{"image_0": "nope"}')).toBeNull();
    expect(parseBatchClassificationResult("no json")).toBeNull();
  });

  it("tells a payload too large from other HTTP errors", () => {
    expect(parseResultError({ success: false, error: "HTTP 413: Payload Too Large", errorKind: "bad_request" }).type).toBe("413");
    expect(parseResultError({ success: false, error: "HTTP 400: bad", errorKind: "bad_request" }).type).toBe("http");
  });
});
