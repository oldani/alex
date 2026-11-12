import { str } from "@earendil-works/chord";
import { obj, arr, union, lit } from "@earendil-works/pi-schema";
export const modelSchema = obj({
  provider: str({ min: 1 }),
  modelId: str({ min: 1 }),
});
export const contentSchema = union([
  str({ min: 1, max: 1_000_000 }),
  arr(
    union([
      obj({ type: lit("text"), text: str() }),
      obj({ type: lit("image"), data: str(), mimeType: str() }),
    ]),
    { minItems: 1 },
  ),
]);
