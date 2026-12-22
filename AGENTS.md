This project enforces strict development practices to maintain code quality and prevent regressions. All AI agents working on this codebase must follow these rules without exception:

## Test-Driven Development (Red-Green TDD)
* **No Bug Fixes Without Tests**: Never write a fix for a bug without first writing a test that reproduces the failure.
* **Red Phase**: Write a unit test (using `node:test` under `tests/unit/`) or an E2E test (using Playwright under `tests/e2e/`) that reproduces the bug. Run the test and verify that it **fails**.
* **Green Phase**: Implement the minimal fix to resolve the bug. Run the test and verify that it **passes**.
* **Refactor**: Clean up the implementation and ensure all other tests in the suite (`pnpm test` and `pnpm run test:playwright`) remain green.
* **Skipped Tests**: If a bug is too complex to resolve immediately but needs to be documented, write the reproducing test and mark it as **skipped** (`test.skip` or `it.skip`), but do not leave it uncommitted.

## OpenType.js Submodule Workflow
* If opentype.js changes are needed, read the [Maintainer Notes: Vendored `opentype.js`](README.md#maintainer-notes-vendored-opentypejs) section in `README.md` for the patching and build workflow.