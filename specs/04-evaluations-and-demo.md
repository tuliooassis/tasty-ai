# 04 Regression and demo

**Goal.** Give an assessor reproducible evidence of conversation quality, tool behavior, model usage, and latency.

## Requirements and acceptance criteria

| ID | Requirement | Given / when / then |
| --- | --- | --- |
| EVAL-01 | Export one Langfuse trace per turn, grouped by thread. Observe graph nodes, MCP calls, and model requests. Capture elapsed time, tokens, and reported provider cost when supplied. | A recorded five-turn demo has five traces under one thread. The trace metadata identifies when the specialist revises its search. Missing provider cost is distinguishable from a reported zero. |
| EVAL-02 | Run deterministic Node tests in CI using synthetic data and mocked providers. | A clean install runs the suite without credentials. A failed assertion fails the CI job. |
| EVAL-03 | Run an opt-in live suite in Spanish, English, and Portuguese. Check route, language, catalog IDs, shortlist size, a strict time limit, and final image presence where applicable. | The command passes when deterministic checks pass, each case scores at least 4/5 for language, continuity, and grounding, and at least one turn revises its search. The run writes `artifacts/live-eval.json`. |
| EVAL-04 | Deliver a five-to-ten-minute recording with five Spanish user turns, the dish image, matching trace, measured usage and latency, graph, evaluation scores, and relevant code. | The assessor can match the displayed chat to its trace and inspect metrics from that run. See the [recording walkthrough](../docs/DEMO.md). |

## Decision rationale

- Deterministic assertions check IDs, routes, filters, and bounds exactly. A separate model judges language and conversational continuity. Scores can vary, so the judge complements the fixed assertions.
- Structured spans connect a response to the model and catalog calls that produced it. A manual live run keeps routine CI independent of service credentials and paid usage.

## Change and verification record

The initial outline specified regressions, a live judge, tracing, and a measured demo. During implementation, the trace export was verified with a local collector, and a provider contract test was added after the initial CI checks.

Eight tests passed [in GitHub Actions](https://github.com/tuliooassis/tasty-ai/actions/runs/49669246249). A fixture-backed browser run exported traces to the local collector. Live judge scores and the measured recording remain open acceptance criteria.
