import type { StampedPlacement } from "./placement";

/** The placement compiled in by the build, or null where nothing defined it (tests). */
export function buildPlacement(): StampedPlacement | null {
  return typeof __PLACEMENT__ === "undefined" ? null : __PLACEMENT__;
}
