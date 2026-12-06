/** Longest sign-off allowed: about six seconds of speech, so it can't crowd out the Short. */
export const MAX_CTA_CHARS = 160;

/** The channel's closing call to action with `{channel}` replaced by its display name. */
export function renderCta(template: string, channelName: string): string {
  return template.replaceAll("{channel}", channelName).trim();
}
