---
name: Tester disabled, GPT calls retained
description: Decision about disabling the tester surface without removing its model-call implementation.
---

The `/tester` frontend route and `/api/tester` backend router are disabled. The tester source remains in the repository because its GPT model calls will be reused later.

**Why:** The tester is not part of the public AI-consultant flow, but its model invocation patterns are still needed for future work.

**How to apply:** Do not delete the tester source or replace its model calls when maintaining the current application. Re-enable the routes only when the tester is intentionally brought back.