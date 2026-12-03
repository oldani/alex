import { createContext } from "solid-js";
import { createConnection, type Connection } from "@/lib/chord/connection";
import { chordArtifacts, type ArtifactsData } from "./artifacts";
import { chordChat, type ChatData } from "./chat";
import { chordCheckout, type CheckoutData } from "./checkout";
import { chordConversations, type ConversationsData } from "./conversations";
import { chordDevices, type DevicesData } from "./devices";
import { chordMcp, type McpData } from "./mcp";
import { chordProviders, type ProvidersData } from "./models";
import { chordProjects, type ProjectsData } from "./projects";
import { chordResources, type ResourcesData } from "./resources";
import { chordReviews, type ReviewsData } from "./reviews";
import { chordSearch, type SearchData } from "./search";
import { chordSettings, type SettingsData } from "./settings";
import { chordStarts, type StartsData } from "./start";
import { chordVoice, type VoiceData } from "./voice";
import { chordWorktrees, type WorktreesData } from "./worktrees";

/** Everything components read from the server, over the page's one Chord connection. */
export type AppData = {
  connection: () => Connection;
  projects: ProjectsData;
  conversations: ConversationsData;
  chat: ChatData;
  artifacts: ArtifactsData;
  reviews: ReviewsData;
  search: SearchData;
  resources: ResourcesData;
  starts: StartsData;
  providers: ProvidersData;
  settings: SettingsData;
  checkout: CheckoutData;
  worktrees: WorktreesData;
  devices: DevicesData;
  mcp: McpData;
  voice: VoiceData;
};

export const AppDataContext = createContext<AppData>();

/** The page's data over its one Chord connection. Call it in the root component. */
export function createChordData(): AppData {
  const chord = createConnection();
  return {
    connection: chord.connection,
    projects: chordProjects(chord),
    conversations: chordConversations(chord),
    chat: chordChat(chord),
    artifacts: chordArtifacts(chord),
    reviews: chordReviews(chord),
    search: chordSearch(chord),
    resources: chordResources(chord),
    starts: chordStarts(chord),
    providers: chordProviders(chord),
    settings: chordSettings(chord),
    checkout: chordCheckout(chord),
    worktrees: chordWorktrees(chord),
    devices: chordDevices(chord),
    mcp: chordMcp(chord),
    voice: chordVoice(chord),
  };
}
