import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useWatch } from "@earendil-works/chord/react";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import {
  ConversationArtifacts,
  type ArtifactSummary,
} from "@plugins/artifacts/contract";
import { useOptionalHold } from "@/lib/chord";

const empty: ArtifactSummary[] = [];

function useArtifactsData(conversation: string | undefined) {
  const ref = useOptionalHold(
    ConversationArtifacts,
    conversation === undefined ? undefined : { conversation },
  );
  const list = useWatch(ref?.artifacts);
  // Versions never change: their contents are kept while the conversation is open, then dropped with it.
  const contents = useMemo(
    () => new Map<string, Promise<string>>(),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- one cache per conversation.
    [conversation],
  );
  return useMemo(() => {
    const artifacts = list ?? empty;
    return {
      conversation,
      ready: list !== undefined,
      /** Every artifact, deleted ones included, newest first. */
      artifacts,
      /** The ones not deleted, for the list and the header's count. */
      shown: artifacts.filter((artifact) => !artifact.deleted),
      find: (id: string) => artifacts.find((artifact) => artifact.id === id),
      /** A version's content; a failed read is forgotten so it can be tried again. */
      read(id: string, version: number) {
        const key = `${id}\0${version}`;
        let content = contents.get(key);
        if (!content) {
          if (!ref) return Promise.reject(new Error("Artifacts are loading"));
          content = ref.read({ id, version }, ctx).then((read) => read.content);
          content.catch(() => contents.delete(key));
          contents.set(key, content);
        }
        return content;
      },
    };
  }, [conversation, ref, list, contents]);
}
export type ArtifactsState = ReturnType<typeof useArtifactsData>;

/** Exported for tests, which give components a fixed state. */
export const ArtifactsContext = createContext<ArtifactsState | null>(null);
/** One hold of the conversation's artifacts for the header, the cards, and the panel. */
export function ArtifactsProvider({
  id,
  children,
}: {
  id: string | undefined;
  children: ReactNode;
}) {
  return (
    <ArtifactsContext.Provider value={useArtifactsData(id)}>
      {children}
    </ArtifactsContext.Provider>
  );
}
export function useArtifacts() {
  const value = useContext(ArtifactsContext);
  if (!value) throw new Error("ArtifactsProvider is missing");
  return value;
}

/** A version's content, for Markdown: `undefined` while it loads. */
export function useArtifactContent(id: string, version: number) {
  const { read, ready } = useArtifacts();
  const [state, setState] = useState<{
    key: string;
    content?: string;
    error?: string;
  }>();
  const key = `${id}\0${version}`;
  useEffect(() => {
    if (!ready) return;
    let live = true;
    read(id, version).then(
      (content) => live && setState({ key, content }),
      (error: unknown) =>
        live &&
        setState({
          key,
          error: error instanceof Error ? error.message : String(error),
        }),
    );
    return () => {
      live = false;
    };
  }, [read, ready, id, version, key]);
  return state?.key === key ? state : undefined;
}
