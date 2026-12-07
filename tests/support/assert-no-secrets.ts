import assert from "node:assert/strict";

// Fails if a secret appears in any captured text. The failure names the text's index, never the secret.
export function assertNoSecrets(texts: string[], secret: string): void {
  assert.ok(secret.length > 0, "assertNoSecrets was given an empty secret");
  const index = texts.findIndex((text) => text.includes(secret));
  assert.ok(index === -1, `a secret appeared in captured text #${index}`);
}
