// vitest-setup.ts: runs before every test file. (Effect UI spike port.)
//
// Foldkit's `setup()` registered its Scene matchers here. Effect UI's test
// tools carry their own assertions (`s.expect(locator).toHaveText(...)`), so
// nothing needs registering.
export {}
