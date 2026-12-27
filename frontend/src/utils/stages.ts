import type { CSSProperties } from "react";

import type { ApplicationStage } from "../api/types";

/** Each tracker stage's accent: its variable in tokens.css, e.g.
 *  "no_response" becomes var(--stage-no-response). */
export function stageColor(stage: ApplicationStage): string {
  return `var(--stage-${stage.replace("_", "-")})`;
}

/** Sets --stage-color on an element, for its CSS to use. */
export function stageStyle(stage: ApplicationStage): CSSProperties {
  return { "--stage-color": stageColor(stage) } as CSSProperties;
}