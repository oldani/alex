export type AuthMethod = {
  type: "api_key" | "oauth";
  name: string;
  subscription?: boolean;
  loginLabel?: string;
};
export type ProviderStatus = {
  id: string;
  name: string;
  methods: AuthMethod[];
  active?: { type: "api_key" | "oauth"; source: string };
  stored?: "api_key" | "oauth";
  error?: { code: "oauth" | "auth"; message: string };
};
export type ModelInfo = {
  provider: string;
  id: string;
  name: string;
  contextWindow: number;
  maxTokens?: number;
  reasoning: boolean;
  thinkingLevels: ThinkingLevel[];
  input: ("text" | "image")[];
  cost?: {
    input: number;
    output: number;
    cacheRead?: number;
    cacheWrite?: number;
  };
};
export type ThinkingLevel =
  | "off"
  | "minimal"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max";
/** The `providers` socket topic: every change to auth also changes the available models. */
export type ProvidersSnapshot = {
  providers: ProviderStatus[];
  models: ModelInfo[];
};
export type ModelSelection = { provider: string; modelId: string };
export type UserSettings = {
  defaultModel: ModelSelection | null;
  defaultThinking: ThinkingLevel;
  showThinking: boolean;
};
export type LoginState =
  | { status: "running"; events: LoginEvent[]; prompt?: LoginPrompt }
  | { status: "done"; provider: ProviderStatus }
  | { status: "failed"; message: string }
  | { status: "cancelled" };
export type LoginEvent =
  | { type: "info"; message: string; links?: { url: string; label?: string }[] }
  | { type: "auth_url"; url: string; instructions?: string }
  | {
      type: "device_code";
      userCode: string;
      verificationUri: string;
      expiresInSeconds?: number;
    }
  | { type: "progress"; message: string };
export type LoginPrompt =
  | {
      id: string;
      type: "text" | "secret" | "manual_code";
      message: string;
      placeholder?: string;
    }
  | {
      id: string;
      type: "select";
      message: string;
      options: { id: string; label: string; description?: string }[];
    };
