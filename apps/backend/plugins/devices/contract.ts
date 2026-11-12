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
  // The authenticated HTTP bootstrap supplies the device and same-origin link base.
  params: { device: str(), origin: str() },
  hostAddress: serverHost,
  variants: {
    owner: {
      state: { devices: arr(Device), current: str(), localOnly: bool() },
      methods: {
        addLink: method(undefined, obj({ url: str(), expires: num() })),
        rename: method(
          obj({ id: str(), label: str({ min: 1, max: 160, pattern: "\\S" }) }),
        ),
        signOut: method(obj({ id: str() })),
        signOutAll: method(),
      },
    },
  },
});
