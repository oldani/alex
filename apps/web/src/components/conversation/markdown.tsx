import type { JSX } from "@solidjs/web";
import type { Nodes, Parents, Root, RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { createMemo, For, Match, Show, Switch } from "solid-js";
import { CopyButton } from "./copy-button";

export function parseMarkdown(text: string): Root {
  return fromMarkdown(text, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });
}

/** Only web links open; anything else (`javascript:`, data URLs) stays text. */
const safeHref = (url: string) => /^(https?:|mailto:|#|\/)/i.test(url);

function Children(props: { node: Parents }) {
  return (
    <For each={props.node.children as RootContent[]} keyed={false}>
      {(child) => <Node node={child()} />}
    </For>
  );
}

function CodeBlock(props: { code: string; lang: string | null | undefined }) {
  return (
    <div class="group/code relative my-3 overflow-hidden rounded-2xl bg-code">
      <div class="flex h-8 items-center gap-2 border-b border-border ps-3 pe-1">
        <span class="flex-1 font-mono text-xs text-muted-foreground">
          {props.lang || "code"}
        </span>
        <CopyButton text={props.code} label="Copy code" size="xs" />
      </div>
      <pre class="overflow-x-auto p-3 font-mono text-xs/5 text-subtle-foreground">
        <code>{props.code}</code>
      </pre>
    </div>
  );
}

function Heading(props: { depth: number; children: JSX.Element }) {
  const cls = () =>
    props.depth <= 2
      ? "mt-5 mb-2 text-[1.125em] font-semibold"
      : "mt-4 mb-1.5 text-[1em] font-semibold";
  return (
    <Switch fallback={<h4 class={cls()}>{props.children}</h4>}>
      <Match when={props.depth === 1}>
        <h2 class={cls()}>{props.children}</h2>
      </Match>
      <Match when={props.depth === 2}>
        <h3 class={cls()}>{props.children}</h3>
      </Match>
    </Switch>
  );
}

function Node(props: { node: Nodes }): JSX.Element {
  const node = () => props.node;
  return (
    <Switch>
      <Match when={node().type === "text" && (node() as { value: string })}>
        {(n) => <>{n().value}</>}
      </Match>
      <Match when={node().type === "paragraph" && (node() as Parents)}>
        {(n) => (
          <p class="my-2 first:mt-0 last:mb-0">
            <Children node={n()} />
          </p>
        )}
      </Match>
      <Match
        when={
          node().type === "heading" && (node() as Parents & { depth: number })
        }
      >
        {(n) => (
          <Heading depth={n().depth}>
            <Children node={n()} />
          </Heading>
        )}
      </Match>
      <Match when={node().type === "strong" && (node() as Parents)}>
        {(n) => (
          <strong class="font-semibold">
            <Children node={n()} />
          </strong>
        )}
      </Match>
      <Match when={node().type === "emphasis" && (node() as Parents)}>
        {(n) => (
          <em>
            <Children node={n()} />
          </em>
        )}
      </Match>
      <Match when={node().type === "delete" && (node() as Parents)}>
        {(n) => (
          <del>
            <Children node={n()} />
          </del>
        )}
      </Match>
      <Match
        when={node().type === "inlineCode" && (node() as { value: string })}
      >
        {(n) => (
          <code class="rounded-lg bg-muted px-1 py-0.5 font-mono text-[0.875em]">
            {n().value}
          </code>
        )}
      </Match>
      <Match
        when={
          node().type === "code" &&
          (node() as { value: string; lang?: string | null })
        }
      >
        {(n) => <CodeBlock code={n().value} lang={n().lang} />}
      </Match>
      <Match
        when={node().type === "link" && (node() as Parents & { url: string })}
      >
        {(n) => (
          <Show when={safeHref(n().url)} fallback={<Children node={n()} />}>
            <a
              href={n().url}
              target="_blank"
              rel="noreferrer"
              class="text-link underline decoration-link/40 underline-offset-2 hover:decoration-current"
            >
              <Children node={n()} />
            </a>
          </Show>
        )}
      </Match>
      <Match
        when={
          node().type === "image" &&
          (node() as { url: string; alt?: string | null })
        }
      >
        {(n) => (
          <Show when={safeHref(n().url)} fallback={<>{n().alt ?? ""}</>}>
            <a
              href={n().url}
              target="_blank"
              rel="noreferrer"
              class="text-link underline underline-offset-2"
            >
              {n().alt || "Image"}
            </a>
          </Show>
        )}
      </Match>
      <Match
        when={
          node().type === "list" &&
          (node() as Parents & {
            ordered?: boolean | null;
            start?: number | null;
          })
        }
      >
        {(n) => (
          <Show
            when={n().ordered}
            fallback={
              <ul class="my-2 list-disc ps-5 marker:text-muted-foreground">
                <Children node={n()} />
              </ul>
            }
          >
            <ol
              start={n().start ?? undefined}
              class="my-2 list-decimal ps-5 marker:text-muted-foreground"
            >
              <Children node={n()} />
            </ol>
          </Show>
        )}
      </Match>
      <Match
        when={
          node().type === "listItem" &&
          (node() as Parents & { checked?: boolean | null })
        }
      >
        {(n) => (
          <li class="my-1 [&>p]:my-0">
            <Show when={typeof n().checked === "boolean"}>
              <span aria-hidden="true" class="me-1.5 font-mono text-xs">
                {n().checked ? "[x]" : "[ ]"}
              </span>
              <span class="sr-only">{n().checked ? "Done: " : "To do: "}</span>
            </Show>
            <Children node={n()} />
          </li>
        )}
      </Match>
      <Match when={node().type === "blockquote" && (node() as Parents)}>
        {(n) => (
          <blockquote class="my-2 border-s-2 border-border ps-3 text-subtle-foreground">
            <Children node={n()} />
          </blockquote>
        )}
      </Match>
      <Match when={node().type === "thematicBreak"}>
        <hr class="my-4 border-border" />
      </Match>
      <Match when={node().type === "break"}>
        <br />
      </Match>
      <Match when={node().type === "table" && (node() as Parents)}>
        {(n) => (
          <div class="my-3 overflow-x-auto">
            <table class="w-full border-collapse">
              <tbody>
                <Children node={n()} />
              </tbody>
            </table>
          </div>
        )}
      </Match>
      <Match when={node().type === "tableRow" && (node() as Parents)}>
        {(n) => (
          <tr class="border-b border-border first:font-medium">
            <Children node={n()} />
          </tr>
        )}
      </Match>
      <Match when={node().type === "tableCell" && (node() as Parents)}>
        {(n) => (
          <td class="px-2 py-1.5 text-start align-top">
            <Children node={n()} />
          </td>
        )}
      </Match>
      <Match when={node().type === "html" && (node() as { value: string })}>
        {(n) => <>{n().value}</>}
      </Match>
      <Match when={"children" in node() && (node() as Parents)}>
        {(n) => <Children node={n()} />}
      </Match>
    </Switch>
  );
}

/** The agent's text as Markdown with GFM: built from its syntax tree, never from HTML. */
export function Markdown(props: { text: string; class?: string | undefined }) {
  const tree = createMemo(() => parseMarkdown(props.text));
  return (
    <div class={["min-w-0 break-words", props.class]}>
      <Children node={tree()} />
    </div>
  );
}
