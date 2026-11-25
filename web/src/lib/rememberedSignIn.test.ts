import { afterEach, expect, it, vi } from "vitest";
import { REMEMBERED_SIGN_IN_TTL_SECONDS, openRememberedSignIn, sealRememberedSignIn } from "./rememberedSignIn";
import { Sealer } from "./resumeSeal";

afterEach(() => vi.useRealTimers());

it("only its own sealer opens a remembered sign-in, for 30 days", async () => {
  vi.useFakeTimers();
  const blob = (await sealRememberedSignIn("test-secret", "fixture-user", "fixture-password"))!;
  expect(blob).toMatch(/^rs1\./);
  expect(blob).not.toContain("fixture-password");
  expect(await openRememberedSignIn("test-secret", blob)).toEqual({ username: "fixture-user", password: "fixture-password" });
  expect(await openRememberedSignIn("other-key", blob)).toBeNull();
  expect(await openRememberedSignIn("test-secret", blob.slice(4))).toBeNull();
  // The resume and keepsake key cannot open it.
  expect(await (await Sealer.from("test-secret"))!.open(blob.slice(4))).toBeNull();
  vi.advanceTimersByTime(REMEMBERED_SIGN_IN_TTL_SECONDS * 1000 + 1);
  expect(await openRememberedSignIn("test-secret", blob)).toBeNull();
});

it("seals nothing without a secret or credentials", async () => {
  expect(await sealRememberedSignIn(undefined, "fixture-user", "fixture-password")).toBeUndefined();
  expect(await sealRememberedSignIn("key", "", "fixture-password")).toBeUndefined();
  expect(await sealRememberedSignIn("key", "fixture-user", "")).toBeUndefined();
});
