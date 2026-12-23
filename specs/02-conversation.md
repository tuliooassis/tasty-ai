# 02 Conversation and memory

**Goal.** Let a diner refine and choose a meal while preserving the language, active constraints, and references established in the conversation.

## Requirements and acceptance criteria

| ID | Requirement | Given / when / then |
| --- | --- | --- |
| CHAT-01 | Use the language of the first substantive request for replies in that thread. A new thread detects its own language. | A Spanish thread followed up in English still receives a Spanish reply. A fresh thread starting in Portuguese uses Portuguese. |
| CHAT-02 | Retain prior constraints unless the user changes them. Resolve ordinal references using the latest displayed shortlist. A comparison preserves shortlist order. | “Compare the first two” uses the displayed IDs. “Something quicker” runs discovery with prior cuisine and carb preferences. An ambiguous selection asks for clarification. |
| CHAT-03 | Let the specialist choose search, lookup, or finish based on tool results. Cap discovery at three MCP calls and return up to three verified options. | After an empty search, the specialist can revise its query and use new results. At the call limit it must finish. An ID absent from tool results cannot enter the shortlist. |
| CHAT-04 | Checkpoint language, cumulative request, filters, ordered shortlist, selection, and up to six recent exchanges. Store cross-thread preferences only when explicitly requested. | After a server restart, the same thread can resolve its original first option. A fresh thread inherits explicitly remembered preferences. Forgetting clears that default for later threads. |
| CHAT-05 | Accept a nonblank message of up to 1,800 characters and an optional thread ID at `POST /api/chat`. Return the thread ID, language, reply, options, final recipe when present, and routing diagnostics. | Invalid input returns 400. A thread owned by another browser profile returns 404. A concurrent turn on the same thread returns 409. |

## Decision rationale

- The orchestrator owns the checkpoint because constraints, output language, and shortlist order must advance together. A separate preference record gives the user control over what carries across threads.
- Search benefits from examining results and revising a query. Comparing source durations and checking IDs have fixed rules, so ordinary functions handle them. Three calls bound latency and spend, with the tradeoff that difficult searches may end with fewer options.
- Plain JavaScript follows the requested stack. Express serves the browser and API from a single local process.

## Change and verification record

The initial outline set thread language, durable memory, and the search budget. During implementation the browser began disabling buttons from older shortlists, because an old button could send an ordinal that now refers to a different recipe.

[Chat tests](../test/chat.test.js) cover search revision, checkpoint reopening, Spanish comparisons, and selection. Chrome fixture checks covered selection and reload. Live model language consistency and refinement quality remain evaluation criteria.
