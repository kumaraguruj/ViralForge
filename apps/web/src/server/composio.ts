import "server-only";
import { createComposioPort, type ComposioPort } from "@viralforge/core/composio/index";

const g = globalThis as unknown as { __vfComposio?: ComposioPort };
/** Server-only: the Composio API key never reaches the browser. */
export function composio(): ComposioPort {
  return (g.__vfComposio ??= createComposioPort(process.env));
}
