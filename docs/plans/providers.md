# Plan: more providers and explicit model choice

Status: approved direction, ready to implement. Delete this file in the last
commit, after the permanent docs describe the behavior.

## Goal

1. Register these pi-ai providers, in this order. This order is the order in
   Settings and the model picker groups.

   | #   | pi-ai ID            | Factory (subpath `@earendil-works/pi-ai/providers/<id>`) | Methods                                 | Env variable         | Chat models |
   | --- | ------------------- | -------------------------------------------------------- | --------------------------------------- | -------------------- | ----------- |
   | 1   | `openai-codex`      | `openaiCodexProvider`                                    | OAuth (ChatGPT Plus/Pro)                | —                    | 8           |
   | 2   | `anthropic`         | `anthropicProvider`                                      | API key, OAuth (Claude Pro/Max)         | `ANTHROPIC_API_KEY`  | 18          |
   | 3   | `opencode`          | `opencodeProvider` (OpenCode Zen)                        | API key                                 | `OPENCODE_API_KEY`   | 85          |
   | 4   | `opencode-go`       | `opencodeGoProvider` (OpenCode Go)                       | API key                                 | `OPENCODE_API_KEY`   | 32          |
   | 5   | `openrouter`        | `openrouterProvider`                                     | API key, OAuth (local callback + paste) | `OPENROUTER_API_KEY` | 403         |
   | 6   | `xai`               | `xaiProvider`                                            | API key, OAuth (device code)            | `XAI_API_KEY`        | 4           |
   | 7   | `deepseek`          | `deepseekProvider`                                       | API key                                 | `DEEPSEEK_API_KEY`   | 2           |
   | 8   | `meta`              | `metaProvider`                                           | API key, OAuth (device code)            | `META_API_KEY`       | 7           |
   | 9   | `vercel-ai-gateway` | `vercelAIGatewayProvider`                                | API key                                 | `AI_GATEWAY_API_KEY` | 307         |

   OpenCode Zen and OpenCode Go are separate pi-ai providers with separate
   saved credentials, but both read `OPENCODE_API_KEY`. Setting that variable
   connects both, and each one validates its own key, because the two plans
   may not accept the same key. Moonshot is not included.

2. Ambient credentials, the environment variables above and Anthropic's
   other variables, connect a provider automatically, as they do today.
   Saved credentials take precedence.
3. Alex never picks a model on its own. When no default model is set, the
   composer shows a **Model** placeholder and a **Thinking** placeholder. The
   owner must choose both before **Send** works. A default that is unavailable
   no longer falls back to another model.
4. The model picker is searchable, because OpenRouter and Vercel together add
   about 700 models.

Out of scope: refreshing model catalogs, the other pi-ai providers, and
custom providers.

## Facts the plan relies on (checked against 1.5.2)

- The API-key method of all nine providers is a single secret: either
  `envApiKeyAuth(name, [VAR])` or Anthropic's custom resolver. The existing
  **API key** field and `setApiKey` validation therefore work unchanged. No
  provider-owned multi-step API-key flow is needed.
- The OAuth flows use events that `logins.ts` and `provider-login.tsx`
  already handle:
  - **xAI** and **Meta** use `device_code` with an HTTPS verification URL.
  - **OpenRouter** opens a local callback server at
    `127.0.0.1/oauth/callback/<uuid>`, sends an HTTPS `auth_url`, and races the
    callback against a `manual_code` prompt. This is the same pattern as
    Anthropic and Codex, so pasting the redirect works from a phone.
- `saveApiKey` checks a key against the model with the lowest `cost.input`.
  For OpenRouter that model is `auto` (cost 0, a router), and 21 other models
  are free. Free models are often rate-limited, but anything other than
  401/403/5xx counts as accepted, so this still works. Commit 1 still makes
  the choice deterministic, as described below.
- `titles.ts` picks the cheapest priced text model of the conversation's
  provider. That is `mistral-nemo` for OpenRouter and Vercel, which works with
  the same key. No change is needed.
- Workers are forked with the server's `process.env`, so ambient keys resolve
  the same way on both hosts.
- `Conversations.create` already requires both `model` and `thinking`
  (`conversations/contract.ts`). The new "no model, no send" rule is a
  web-only change, and the backend keeps rejecting a create without them.

## Commit 1: `feat(providers): add OpenCode Zen and Go, OpenRouter, xAI, DeepSeek, Meta and Vercel`

1. `apps/backend/plugins/providers/registry.ts`:

   ```ts
   import { builtinProviders } from "@earendil-works/pi-ai/providers/all";
   /** The providers Alex offers, in display order. */
   const IDS = [
     "openai-codex",
     "anthropic",
     "opencode",
     "opencode-go",
     "openrouter",
     "xai",
     "deepseek",
     "meta",
     "vercel-ai-gateway",
   ];
   const all = builtinProviders();
   export const PROVIDERS = IDS.flatMap((id) =>
     all.filter((p) => p.id === id),
   );
   ```

   Using the one `providers/all` module keeps a single host-package entry and
   a single test override. Building all of pi-ai's provider objects takes
   about 30 ms, once per host. Keep the export name `PROVIDERS`, because
   `test/support/workers.ts` overwrites this file.

2. `apps/backend/plugins/providers/service.ts`, `statuses()`: keep the order
   from `models.getProviders()`, which follows registration order.
   `available()` currently sorts models by `a.provider.localeCompare(...)`.
   Replace that with the provider's index in `models.getProviders()`, then by
   name, so the picker groups follow the table above. Update the expected sort
   in `test/providers/models.test.ts` if needed.
3. `service.ts`, `saveApiKey`: choose the verification model as
   `models.filter((m) => m.cost.input > 0).sort(byInputCost)[0] ??
   models[0]`, so the check never hits a router or a rate-limited free model.
4. `apps/backend/src/hosts/host-packages.ts`: replace the `anthropic` and
   `openai-codex` imports and entries with
   `"@earendil-works/pi-ai/providers/all": allProviders`. Keep `faux`.
5. `apps/backend/test/providers/providers.test.ts`: the test currently
   overrides `providers/anthropic` and `providers/openai-codex`. Instead:
   - Build the fixture like `models.test.ts` does, with
     `createProvider({ id: "anthropic", name: "Anthropic", models:
     faux.provider.getModels().map((m) => ({ ...m, provider: "anthropic" })),
     api: { stream, streamSimple }, auth: { apiKey, oauth } })`, using the
     test's existing `apiKey` and `oauth` objects.
   - Override only
     `"@earendil-works/pi-ai/providers/all": { ...SERVER_PACKAGES[...],
     builtinProviders: () => [fixture] }`.
   - Replace `"faux"` with `"anthropic"` in `setApiKey`, `startLogin`, and
     `logout` calls. The registry's ID filter keeps the fixture, and the test
     still covers the real registry file.
6. Add one test in `apps/backend/test/providers/registry.test.ts` that imports
   the real `PROVIDERS` and asserts that their IDs equal the nine IDs in
   order, each with at least one model. This tests Alex's list, not pi-ai.
7. Docs:
   - `docs/configuration.md`: replace the `ANTHROPIC_API_KEY` row with one row
     per environment variable in the table above, or with one row and a
     sentence listing them. Add: "Saved credentials take precedence. Alex
     reads only these variables, not pi's settings."
   - `docs/operations.md`, section "Use environment credentials": generalize
     it to the list. Note that OpenRouter sign-in, like Anthropic and Codex,
     accepts a pasted redirect address, and that xAI and Meta show a device
     code.
   - `README.md`, section "Send a message": name the nine providers, or say
     "connect a provider in **Settings → Providers**".
   - `docs/roadmap.md`, Verification gaps: replace "Real Anthropic and OpenAI
     accounts" with "Real accounts for each provider, including OpenRouter's
     pasted redirect and the xAI and Meta device codes."

## Commit 2: `feat(web): require an explicit model and thinking level`

### Settings (`apps/backend/plugins/settings/contract.ts`)

- `defaultThinking: nullable(thinkingSchema)`, with default `null`.
  `defaultModel` is already nullable with default `null`. Stored rows with a
  level stay valid, so no migration is needed.
- `UserSettings` and `ModelSelection` keep their shapes. Update the
  `ThinkingLevel | null` uses that the type checker reports.

### Pure choice logic (`apps/web/src/features/providers/model-selection.ts`)

Add one function that returns the composer's effective choice, and test it
beside the module in `model-selection.test.ts`:

```ts
/** What the composer shows and sends. Never picks a model the owner did not choose. */
export function resolveChoice(input: {
  models: readonly ModelInfo[] | undefined;
  requested: ModelSelection | null | undefined; // conversation model, local choice, or default
  thinking: ThinkingLevel | null | undefined; // conversation, local choice, or default
}): {
  model: ModelInfo | undefined; // undefined: show the "Model" placeholder
  missing: ModelSelection | undefined; // a requested model that is not available
  thinking: ThinkingLevel | null; // null: show the "Thinking" placeholder
  levels: readonly ThinkingLevel[];
};
```

Rules:

- `model` is `findModel(models, requested)`. There is no `models[0]`
  fallback.
- `missing` is `requested` when it is set and not found, so the UI can name it.
- `levels` are the model's `thinkingLevels`, or `[]` without a model.
- `thinking`:
  - without a model: `null`;
  - when the model supports only `["off"]` (non-reasoning): `"off"`, because
    there is nothing to choose;
  - otherwise `clampThinking(levels, thinking)` when `thinking` is set, or
    `null`.

Test the cases once each:

- no default;
- default available;
- default unavailable gives `missing` and no fallback;
- a non-reasoning model gives `"off"`;
- a requested level is clamped;
- no level chosen gives `null`.

### `use-model-choice.ts`

- Use `resolveChoice`. Remove `fallback`.
- `requested` is `current.model` for an existing conversation, and
  `chosen ?? settings?.defaultModel` for a draft.
- `thinking` is `current.thinking` for an existing conversation, and
  `chosenThinking ?? settings?.defaultThinking` for a draft.
- `setModel(next)`: keep the chosen level, clamped to the new model's levels.
  If none was chosen, leave it `null`.
- `cycleThinking` with `null` picks the first non-`off` level.
- `cycleModel` without a selection picks `models[0]`. That is fine, because
  the owner pressed the shortcut.
- Expose `model: ModelSelection | null`, `selectedModel`, `missing`,
  `thinking: ThinkingLevel | null`, and `thinkingLevels`.

### `use-workspace.ts`

- `send`: return `false` unless `choice.selectedModel` and `choice.thinking`
  are set. A new conversation's `Start.thinking` stays non-null.
- `disabledReason`, in this order:
  1. models loading: "Loading models…";
  2. no models at all: "Connect a provider to start." (`Composer` keeps the
     **Connect provider** button for this case only);
  3. `choice.missing`: "{provider}/{modelId} isn't available. Choose another
     model." Use the model ID, because the name is unknown when the model is
     missing;
  4. no model: "Choose a model.";
  5. no thinking: "Choose a thinking level.";
  6. the existing project checks.

  Run the wording through the `better-writing` skill.

### `composer.tsx` and `model-picker.tsx`

- Remove the `choice.fallback` notice.
- Show `ModelPicker` with `value={choice.model}`. Its placeholder is `Model`.
- Always show `ThinkingPicker` when a model with more than `["off"]` is
  selected. Without a model, show it disabled with placeholder `Thinking`, so
  both placeholders are visible. Hide it for non-reasoning models, as today.
  `ThinkingPicker` accepts `value: ThinkingLevel | null`, with placeholder
  `Thinking`.
- The send button is disabled when `disabledReason` is set. Today it checks
  only `!draft.trim() || pending`; add `disabledReason`.

### `general-settings.tsx`

- No default is a blank picker, not a menu option. Remove `allowAutomatic`
  ("First available model"). A `null` value shows the placeholder (`Model`,
  `Thinking`), the same as the composer.
- Clearing: when a default is set, show a small ghost icon button (`X`,
  `aria-label="Clear default model"` or `"Clear default thinking"`) after the
  picker, which saves `null`. This is the only way back to blank, because a
  select can't be emptied otherwise. Clearing the model leaves thinking as it
  is.
- The **Default thinking** picker lists every level from `THINKING_LEVELS`
  when no default model is set, and the model's levels otherwise, as today.
- Description: "Used for new conversations. Leave blank to choose for each
  conversation."
- Keep the "saved default is unavailable" message, and remove the "Alex uses
  the first connected model" text.

### Tests

- Vitest: `resolveChoice`, as above.
- Backend: `apps/backend/test/server/server.test.ts:249` sets an invalid
  `defaultThinking`. Make sure `null` is accepted and `"wrong"` still falls
  back to the default.
- Docs: `docs/architecture.md` has no model-choice section. Add two sentences
  under "Message delivery": a new conversation needs an explicit model and
  thinking level, and Alex never picks one.

## Commit 3: `feat(web): provider settings for the new providers`

Read the `better-layout`, `better-writing`, and `ui-polish` skills. Use only the
existing `apps/web/src/components/ui/` components. Don't edit vendored files.

- `ProviderSettings`:
  - **Connected** first: providers with `active`, `stored`, or `error`. These
    use the current card `ProviderRow`, unchanged.
  - **Available**: one compact row per other provider, in registry order. Each
    row shows the name, the environment variable hint as muted text when
    known, and actions:
    - `Add API key` toggles the existing key form inline, using
      `Collapsible`;
    - `method.loginLabel ?? "Sign in"` starts OAuth, as today.

  Nine rows fit without search, so don't add search.
- Put the split and order logic in
  `apps/web/src/features/providers/provider-list.ts`, with a Vitest test
  beside it. Keep components thin.
- `provider-login.tsx`: no change is expected. If manual testing shows that
  the device-code view needs it, open the verification URL with the code
  prefilled. xAI and Meta already send `verificationUriComplete` when they
  have it.

## Commit 4: `feat(web): searchable model picker`

- Rewrite `ModelPicker` as a combobox:
  - `Popover`, whose trigger shows the model name or the `Model`
    placeholder;
  - inside it, `Command` with `CommandInput` (`Search models`) and a
    `CommandList` with one `CommandGroup` per provider.
- Group headings use the provider display name from `useProviders().providers`
  instead of `capitalize(provider)`. Groups follow registry order.
- Each `CommandItem` needs a unique, searchable value:
  `` `${providerName} ${model.name} ${model.id}` ``. Map the selection back
  through `modelKey`.
- Keep the props (`models`, `value`, `onChange`, `label`, `disabled`,
  `placeholder`). Remove `allowAutomatic`; `null` renders the placeholder.
- `ThinkingPicker` stays a `Select`.
- Add a happy-dom Vitest test beside the component: typing filters the list,
  and choosing an item calls `onChange` with `{ provider, modelId }`.

## Checks before each commit

Follow `AGENTS.md`:

1. Update the docs that describe the changed behavior.
2. Run `npm run format`, then `npm run format:check`, `npm run typecheck`,
   `npm test`, and `npm run build`.

Never call real model APIs in tests.
