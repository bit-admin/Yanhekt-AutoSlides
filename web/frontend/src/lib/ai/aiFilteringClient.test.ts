import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../stores/authStore", () => ({ authStore: { token: { value: "0".repeat(32) } } }));

import { configStore } from "../../stores/configStore";
import { isAIFilteringActive } from "./aiFilteringClient";

describe("the AI filtering gate", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("follows the setting on the main site and stays off in the WebVPN edition", () => {
    configStore.aiFilteringEnabled = true;
    configStore.aiServiceType = "builtin";
    vi.stubGlobal("__WEBVPN__", false);
    expect(isAIFilteringActive()).toBe(true);
    vi.stubGlobal("__WEBVPN__", true);
    expect(isAIFilteringActive()).toBe(false);
  });
});
