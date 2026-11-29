import { readonly, ref } from "vue";
import { isNavigationFailure, NavigationFailureType, type Router } from "vue-router";

/**
 * Which route the app is still on its way to. A navigation stays pending while
 * its lazy route chunk downloads, with the old page still on screen.
 *
 * Also wraps `router.push` so that pushing the pending destination again (an
 * impatient second click) joins the first navigation instead of restarting it.
 */
export function trackPendingNavigation(router: Router) {
  const pendingPath = ref<string | null>(null);
  let pendingPush: { path: string; result: ReturnType<Router["push"]> } | null = null;

  const clear = () => {
    pendingPath.value = null;
    pendingPush = null;
  };

  router.beforeEach((to) => {
    pendingPath.value = to.fullPath;
  });
  router.afterEach((_to, _from, failure) => {
    // Cancelled means a newer navigation took over and is still pending.
    if (!isNavigationFailure(failure, NavigationFailureType.cancelled)) clear();
  });
  // A route chunk that fails to load ends here, not in afterEach.
  router.onError(clear);

  const push = router.push;
  router.push = (to) => {
    const path = router.resolve(to).fullPath;
    if (pendingPush?.path === path && pendingPath.value === path) return pendingPush.result;
    const result = push(to);
    pendingPush = { path, result };
    return result;
  };

  return { pendingPath: readonly(pendingPath) };
}
