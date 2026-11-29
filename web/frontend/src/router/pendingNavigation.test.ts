import { describe, expect, it } from "vitest";
import { defineComponent } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";
import { trackPendingNavigation } from "./pendingNavigation";

const Page = defineComponent({ render: () => null });

function setup() {
  const chunk = { loads: 0, resolve: () => {}, reject: () => {} };
  const lazy = () =>
    new Promise<typeof Page>((resolve, reject) => {
      chunk.loads += 1;
      chunk.resolve = () => resolve(Page);
      chunk.reject = () => reject(new Error("chunk failed"));
    });
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/", component: Page },
      { path: "/other", component: Page },
      { path: "/player/:id", component: lazy },
    ],
  });
  return { router, chunk, ...trackPendingNavigation(router) };
}

// The lazy loader runs after a few microtask hops of guards.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("trackPendingNavigation", () => {
  it("is pending while the route chunk loads", async () => {
    const { router, chunk, pendingPath } = setup();
    await router.push("/");
    const done = router.push("/player/1");
    await settle();
    expect(pendingPath.value).toBe("/player/1");
    chunk.resolve();
    await done;
    expect(pendingPath.value).toBeNull();
  });

  it("joins a repeated push to the pending destination", async () => {
    const { router, chunk } = setup();
    await router.push("/");
    const first = router.push("/player/1");
    await settle();
    expect(router.push("/player/1")).toBe(first);
    chunk.resolve();
    await first;
    expect(chunk.loads).toBe(1);
    expect(router.currentRoute.value.fullPath).toBe("/player/1");
  });

  it("lets a different destination take over", async () => {
    const { router, chunk, pendingPath } = setup();
    await router.push("/");
    const first = router.push("/player/1");
    await settle();
    await router.push("/other");
    chunk.resolve();
    await first;
    expect(router.currentRoute.value.fullPath).toBe("/other");
    expect(pendingPath.value).toBeNull();
  });

  it("clears and allows a retry after the chunk fails", async () => {
    const { router, chunk, pendingPath } = setup();
    await router.push("/");
    const failed = router.push("/player/1");
    await settle();
    chunk.reject();
    await expect(failed).rejects.toThrow();
    expect(pendingPath.value).toBeNull();
    const retry = router.push("/player/1");
    expect(retry).not.toBe(failed);
    await settle();
    chunk.resolve();
    await retry;
    expect(router.currentRoute.value.fullPath).toBe("/player/1");
  });
});
