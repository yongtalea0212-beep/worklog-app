// Used only by the UI harness (TEAM_FAKE_DB=1): createClient → shared in-memory DB.
export const createClient = () => globalThis.__fakeSb
