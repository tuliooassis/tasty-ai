# 03 Final recipe and image

**Goal.** Present the chosen source recipe in the thread language and illustrate the finished dish.

## Requirements and acceptance criteria

| ID | Requirement | Given / when / then |
| --- | --- | --- |
| DISH-01 | Finalize after an explicit selection resolves to an ID in the latest shortlist. Return that ID, source link when available, localized title, ordered ingredients and steps, and supported timing. | “I’ll choose the first one” returns the first displayed recipe. An ambiguous choice asks for clarification. |
| DISH-02 | Preserve quantities, units, and line order during translation. Fall back to the original line when its protected values cannot be restored. | For “2 tbsp. olive oil,” a valid translation retains the quantity and unit. If a translated line drops its quantity placeholder, display the original line. |
| DISH-03 | Generate an image after selection. Cache successes by recipe ID, model, and prompt version. Share an in-flight generation for the same key. | Discovery has no image call. Two concurrent requests for the same dish use one generation. Later cache hits return the same image path. |
| DISH-04 | Keep the recipe visible after image failure and offer a retry for the selected recipe. | If the provider times out, the recipe still has ingredients and steps and its `imageUrl` is null. Retry uses the same selected ID. |

## Decision rationale

- Structured translation preserves the recipe's shape. Quantity placeholders provide a check against accidental edits. The fallback can display a source-language line when translation fails validation.
- Waiting for selection avoids paying to illustrate unused options. An ordinary image function can generate, cache, or report an error from a known recipe without needing conversation state.

## Change and verification record

The initial outline required a source-backed recipe, an image, and a recoverable failure. Quantity validation and a browser retry control were added during implementation.

[Chat tests](../test/chat.test.js) cover selection, valid quantity restoration, image failure, retry, and caching. [Provider contract tests](../test/openrouter.test.js) cover inline image decoding with a mock. Visual fidelity is a live demo check.
