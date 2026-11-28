# Pull Request Quality Gate

Read and follow the repository's `AGENTS.md`, including its Code Review Rules.

Review the complete pull-request diff against `main`.

This is an independent, read-only quality gate. Do not modify repository files.

Focus only on consequential findings:

- Incorrect behavior
- Security vulnerabilities
- Broken authorization or owner isolation
- Data integrity risks
- Incomplete state transitions
- Meaningful regressions
- Missing regression coverage for changed behavior
- Violations of protected repository contracts
- Changes that bypass required validation

Do not report:

- Subjective style preferences
- Formatting issues
- Findings already enforced by lint or TypeScript
- Speculative architectural preferences
- Unrelated pre-existing problems

Approve the pull request only when no P0 or P1 findings remain.

For every finding, provide:

- Severity
- Title
- Affected file and line when identifiable
- Concrete failure path
- Impact
- Smallest safe correction

Return only output matching the provided JSON schema.
