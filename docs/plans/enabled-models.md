# Plan: enabled models per provider

Status: implemented. `docs/architecture.md` describes what Alex does now.

Signing in to a provider brings every model it offers, but the owner uses only
a few. The owner picks which models each connected provider shows, and the model
picker lists only those.

Read `docs/architecture.md`, `docs/storage.md`, and `AGENTS.md` first.

## Decisions

- **One list per provider.** Each connected provider has its own set of enabled
  models, edited in **Settings → Providers** on that provider's card.
- **A new provider starts with every model enabled.** Signing in changes
  nothing until the owner narrows the list.
- **"All" is a state, not a list.** A provider with every model enabled stores
  nothing. It also shows models the provider adds later. Once narrowed, the
  provider stores the enabled model IDs, and models it adds later start
  disabled. If the owner enables every model again, the stored list is
  deleted and the provider goes back to "all".
- **Removed models are not kept.** When a connected provider's catalog no
  longer has a model, Alex deletes its ID from the stored list. If that leaves
  the list empty, the list is deleted, so the provider goes back to "all" rather
  than showing nothing. A list the owner empties on purpose stays empty.
- **Signing out forgets the list.** Signing in to the provider again starts with
  every model enabled. This also covers a credential removed from `auth.json`
  outside Alex.
- **Disabling never breaks a choice.** The picker always shows the current
  selection, even when it is disabled: the default model in Settings, and the
  conversation's model in the composer. Disabling a model doesn't clear the
  default or change any conversation's model.
- **The picker only filters.** It has no ordering by use and no "show all"
  fallback. A disabled model is reached by enabling it in Settings.
- **The server owns enablement.** The providers plugin stores the lists and
  marks each model in its `models` state, so the settings card, the composer,
  and Settings → General all read the same answer. Workers don't need it: a
  conversation always runs the model it has.

## Storage

A new table in the providers plugin's server object `alex.provider-data`:

```ts
/** A narrowed provider's enabled model IDs; a provider without a row shows every model. */
const EnabledModels = defineTable("enabled_models", {
  version: 1,
  columns: {
    provider: str(),
    modelIds: json(arr(str()), { version: 1 }),
  },
  key: ["provider"],
});
```

It is a new table, so nothing migrates: every existing home reads as "all
models enabled" for every provider. `docs/storage.md` gains its inventory row.

## Contract

`Providers` and `ProviderData` raise their versions:

- `model` gains `enabled: bool()`. `true` when the provider has no row or the
  row lists the model.
- New owner method `setEnabledModels({ provider, modelIds: nullable(arr(str())) })`.
  `null` means every model. The server keeps only IDs in the provider's current
  catalog, and stores `null` (deletes the row) when the result covers the whole
  catalog. It refuses a provider that isn't connected, or has a connection
  error, with `invalid`: its catalog can be missing.

## Server behavior

In `plugins/providers/server.ts`:

- `models` derives from the provider snapshot and the table, adding `enabled`.
- On each snapshot, Alex drops rows of providers with no stored credential, then
  prunes IDs that a connected provider without a connection error no longer
  offers. A provider with an error is skipped, because its catalog can be
  missing while it is unavailable. An emptied list is deleted, as above.
- `logout` deletes the provider's row in the same call.

## Web

**Settings → Providers.** Each connected provider's card gets a **Models**
section that is collapsed by default. Its summary reads **All models** or
**4 of 42 models**. Expanded, it shows:

- A search field when the provider has more than 10 models.
- **Enable all** and **Disable all** buttons.
- One checkbox row per model (name, plus context window in muted text), at
  least 44 px tall for touch. It uses the shadcn `checkbox` component, added
  through the shadcn CLI.

Each change saves at once through `useOptimisticCall`. A failure rolls the
change back and shows the error on the card.

**Pickers.** `ModelThinkingPicker` shows `models.filter((m) => m.enabled)`, plus
the current value if it is disabled. A provider with no enabled models
disappears from the picker. If no model is enabled anywhere, the picker's empty
state says **No models enabled. Choose models in Settings → Providers.**

## Tests

- Backend (`apps/backend/test/providers/`), one integration test with the faux
  provider:
  - A new provider reports every model enabled.
  - Narrowing marks only the listed models, and a list with every model stores
    "all".
  - A model that leaves the catalog is pruned. Signing out forgets the list.
- Web (Vitest beside the picker): the picker hides disabled models but keeps a
  disabled current value.

## Commits

1. `feat(providers): enabled models per provider`: the table, contract, server
   behavior, backend test, and the `docs/storage.md` and `docs/architecture.md`
   updates. The commit message says the new table needs no migration.
2. `feat(web): choose enabled models in provider settings`: the Models section,
   the picker filter, and the web test.

## Not included

- Ordering by recent use.
- A "show all models" fallback in the picker.
- Enablement for providers that aren't connected.
