import { defineFacet, local } from "@alex/app/v1";
import { Extensions } from "@alex/app/v1/worker";
import { hook, ToolTask } from "@earendil-works/pi-durable";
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
      async () => {
        const coding = createCodingTools({
          images: await createNodePhotonImages(),
        });
        return {
          ...coding,
          hooks: [
            ...(coding.hooks ?? []),
            hook(ToolTask, {
              afterTool(call, result) {
                // Durable keeps structuredOutput for programs; preserve bash metadata for transcript clients.
                return call.name === "bash" &&
                  result.structuredOutput !== undefined
                  ? {
                      ...result,
                      details: { structuredOutput: result.structuredOutput },
                    }
                  : result;
              },
            }),
          ],
        };
      },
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
