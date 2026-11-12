import {
  arr,
  num,
  obj,
  str,
  bool,
  remote,
  method,
  serverHost,
} from "@alex/app/v1";
export const Device = obj({
  id: str(),
  label: str(),
  created: num(),
  lastUsed: num(),
});
export const Devices = remote("alex.devices", {
  version: 1,
  params: {},
  hostAddress: serverHost,
  variants: {
    owner: {
      // `current` is the caller's own device, from its principal.
      state: { devices: arr(Device), current: str(), localOnly: bool() },
      methods: {
        // `origin` is the page's: the link base when no public URL is configured.
        addLink: method(
          obj({ origin: str() }),
          obj({ url: str(), expires: num() }),
        ),
        rename: method(
          obj({ id: str(), label: str({ min: 1, max: 160, pattern: "\\S" }) }),
        ),
        signOut: method(obj({ id: str() })),
        signOutAll: method(),
      },
    },
  },
});
