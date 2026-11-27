import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import { LucideProvider } from "@lucide/solid";
import { Title } from "@solidjs/meta";
import { Loading } from "solid-js";
import { AppLayout } from "./components/layout/app-layout";
import { AppDataContext, createChordData } from "./data/app-data";
import { createFixtureData } from "./data/fixtures/fixture-data";
import { Router } from "./router";
import "./App.css";

export default function App() {
  const data =
    import.meta.env.MODE === "fixtures"
      ? createFixtureData()
      : createChordData();
  return (
    <LucideProvider size={16} strokeWidth={1.5} absoluteStrokeWidth>
      <AppDataContext value={data}>
        <Router>
          {(props) => (
            <AppLayout>
              <Title>Alex</Title>
              <Loading>{props.children}</Loading>
            </AppLayout>
          )}
        </Router>
      </AppDataContext>
    </LucideProvider>
  );
}
