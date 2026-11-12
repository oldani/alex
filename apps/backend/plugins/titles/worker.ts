import { defineFacet } from "@alex/app/v1";
import { Extensions } from "@alex/app/v1/worker";
import { AlexTitles } from "./titles.ts";
export default defineFacet((_, self) =>
  self.contribute(Extensions, { "alex.titles": AlexTitles }),
);
