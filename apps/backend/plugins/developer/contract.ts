import { nullable, remote, serverHost, str } from "@alex/app/v1";

/** Alex developing itself: the web build that pages should run. */
export const Developer = remote("alex.developer", {
  version: 1,
  params: {},
  hostAddress: serverHost,
  variants: {
    owner: { state: { webBuild: nullable(str()) } },
  },
});
