import { createRouter, memoryHistory } from "@solidjs/router";
import { render } from "@solidjs/testing-library";
import { LucideProvider } from "@lucide/solid";
import { AppLayout } from "@/components/layout/app-layout";
import { AppDataContext } from "@/data/app-data";
import {
  createFixtureData,
  type FixtureData,
} from "@/data/fixtures/fixture-data";
import { prototypeFixtures, type Fixtures } from "@/data/fixtures/prototype";
import NewConversation from "@/routes/index";
import ConversationPage from "@/routes/c/[id]";

/** Renders the whole app over fixture data at `path`, as the browser would. */
export function renderApp(
  options: { path?: string; fixtures?: (fixtures: Fixtures) => void } = {},
) {
  let data!: FixtureData;
  const history = memoryHistory(options.path ?? "/");
  const Router = createRouter({
    routes: [
      { path: "/", component: NewConversation },
      { path: "/c/:id", component: ConversationPage },
    ],
    history,
  });
  const view = render(() => {
    const fixtures = prototypeFixtures();
    options.fixtures?.(fixtures);
    data = createFixtureData(fixtures);
    return (
      <LucideProvider size={16} strokeWidth={1.5} absoluteStrokeWidth>
        <AppDataContext value={data}>
          <Router>{(props) => <AppLayout>{props.children}</AppLayout>}</Router>
        </AppDataContext>
      </LucideProvider>
    );
  });
  return { ...view, data, fx: data.fx, history };
}
