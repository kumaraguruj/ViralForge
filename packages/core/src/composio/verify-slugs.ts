import type { ComposioPort } from "./port";

export class SlugVerificationError extends Error {
  override readonly name = "SlugVerificationError";
  constructor(readonly problems: string[]) {
    super(`Composio slug verification failed:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
  }
}

const sorted = (xs: readonly string[]) => [...xs].sort();

/**
 * Fails fast at startup when a slug is missing or its required inputs differ from the pinned snapshot.
 * Missing slugs are reported first, then schema changes.
 */
export async function verifySlugs(
  port: ComposioPort,
  slugs: readonly string[],
  snapshot: Readonly<Record<string, readonly string[]>>,
): Promise<void> {
  const missing: string[] = [];
  const changed: string[] = [];
  for (const slug of slugs) {
    const tool = await port.getRawTool(slug);
    const expected = snapshot[slug];
    if (!tool) {
      missing.push(`${slug}: missing`);
      continue;
    }
    if (!expected) {
      changed.push(`${slug}: no snapshot entry (add it to snapshot.json)`);
      continue;
    }
    const actual = sorted(tool.inputParameters.required ?? []);
    if (JSON.stringify(actual) !== JSON.stringify(sorted(expected))) {
      changed.push(`${slug}: required changed from [${sorted(expected).join(",")}] to [${actual.join(",")}]`);
    }
  }
  const problems = [...missing, ...changed];
  if (problems.length > 0) throw new SlugVerificationError(problems);
}
