// vitest-setup.ts: runs before every test file.
//
// Nothing needs setting up. Effect UI's test tools carry their own
// assertions (`s.expect(locator).toHaveText(...)`), so there are no
// matchers to register with Vitest. The file is kept, and named in
// `vitest.config.ts`, as the one place for anything every test file should
// have.
export {}
