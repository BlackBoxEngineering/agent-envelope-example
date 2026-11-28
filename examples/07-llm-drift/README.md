# LLM Drift

## Abstract

This shows the boundary between model intent and delegated authority. The LLM can ask for extra tool calls, but the bot can only mint capabilities allowed by the active delegate.

## Run

```bash
npm run llm:drift
npm run llm:drift:portal
```

## Expected Result

Both modes call Bedrock. The default run creates an ephemeral read-only delegate. Portal mode fetches the configured delegate and submits each in-scope mint request for hosted admission before deriving the local action key. With the shared support delegate, reads, messages and refunds can all be in scope.
