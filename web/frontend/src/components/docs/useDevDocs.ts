// The Developer Docs catalogue (docs/README.md on GitHub), shared by the docs
// home and the article sidebar so the index is fetched once per page load.
import { ref } from "vue";
import { loadDevIndex, type DevDocGroup } from "../../lib/githubDoc";

const status = ref<"idle" | "loading" | "ready" | "error">("idle");
const groups = ref<DevDocGroup[]>([]);

function load(): void {
  status.value = "loading";
  loadDevIndex()
    .then((list) => {
      groups.value = list;
      status.value = "ready";
    })
    .catch(() => {
      status.value = "error";
    });
}

export function useDevDocs() {
  if (status.value === "idle") load();
  return { status, groups, retry: load };
}
