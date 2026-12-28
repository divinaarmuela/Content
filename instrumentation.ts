/**
 * ONE CLAUDE KEY FOR THE WHOLE APP (the owner, 28 Dec 2026: "ANT_API_KEY, didn't I say to use this"). The working key
 * lives in ANT_API_KEY; the Anthropic SDK, the AI SDK's anthropic provider and a dozen routes read ANTHROPIC_API_KEY.
 * At server start the working key is put where they all look, so no call site can be left on the old one.
 */
export function register() {
  const k = process.env.ANT_API_KEY?.trim()
  if (k) process.env.ANTHROPIC_API_KEY = k
}
