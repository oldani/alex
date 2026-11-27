import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import { LucideProvider } from "@lucide/solid";
import { Title } from "@solidjs/meta";
import { Loading } from "solid-js";
import { Router } from "./router";
import "./App.css";

export default function App() {
  return (
    <LucideProvider size={16} strokeWidth={1.5} absoluteStrokeWidth>
      <Router>
        {(props) => (
          <>
            <Title>Alex</Title>
            <Loading>{props.children}</Loading>
          </>
        )}
      </Router>
    </LucideProvider>
  );
}
