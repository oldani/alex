import { defineFacet, local } from "@alex/app/v1";
import { Extensions } from "@alex/app/v1/worker";
import { createCodingTools } from "@earendil-works/pi-durable/tools";
import { createNodePhotonImages } from "@earendil-works/pi-durable/images/node";
const Tools = local("alex.coding-tools", {
  version: 1,
  params: {},
  members: {},
});
export default defineFacet((host) =>
  host.serve(Tools, (_, self) => {
    const tools = self.open(
      async () => createCodingTools({ images: await createNodePhotonImages() }),
      () => {},
    );
    self.contribute(Extensions, {
      get "coding-tools"() {
        return tools.value;
      },
    });
    return {};
  }),
);
