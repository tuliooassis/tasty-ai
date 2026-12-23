# TastyAI specifications

These specs give each requirement an observable acceptance scenario. The rationale entries explain decisions closely tied to those requirements. [architecture guide](../docs/ARCHITECTURE.md) covers the full system design.

| Area | Specification |
| --- | --- |
| Dataset and retrieval | [Catalog and MCP](01-catalog.md) |
| Conversation and agent decisions | [Conversation and memory](02-conversation.md) |
| Selected recipe and generated image | [Final recipe and image](03-recipes-and-images.md) |
| Verification and submission | [Regression and demo](04-evaluations-and-demo.md) |

The [original acceptance outline](https://github.com/tuliooassis/tasty-ai/commit/aec840d) preceded the implementation commit. It captured the milestones and left several behaviors underspecified. This revision was written after implementation. The change records identify what was learned while building, and the evidence entries identify which scenarios were verified.

For a future change, record the affected requirement, example inputs and expected outcomes, and any tradeoff before editing code. After implementation, record the verification result and decisions that changed. This plain-Markdown format draws on [OpenSpec's concrete requirement scenarios](https://github.com/Fission-AI/OpenSpec#see-it-in-action) and [GitHub Spec Kit's specification workflow](https://github.github.com/spec-kit/).
