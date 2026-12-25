# Todo frontend

One service of a system spread over several repositories. The orchestrator repository runs them together
and holds the end-to-end tests.

Run `./check` before calling a change done. CI runs the same script, and it must pass to merge. Do not weaken
or remove a test to make it pass; if a test is wrong, say so and explain why.

- `client/` is the React app. All API calls go through `client/src/api.ts`.
- `src/Gateway/` is the YARP gateway that serves the app and forwards `/api`.
- Client tests are next to the code (`*.test.tsx`) and fake `fetch`. Gateway tests are in `tests/Gateway.Tests`.
- Find elements by role or label, in tests and in the end-to-end suite. Renaming a label or button can break that
  suite, which lives in the orchestrator repository.

## Contract

The API is released separately, so do not rely on an endpoint or field before it is on the API's main branch.
`Todo` in `client/src/api.ts` mirrors what the API returns.
