import { afterEach, expect, it, vi } from "vitest";
import { api, ApiError } from "./api";
afterEach(() => vi.unstubAllGlobals());
it("sends same-origin JSON requests and returns parsed values", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ ok: true }));
  vi.stubGlobal("fetch", fetch);
  expect(await api("POST", "/api/example", { title: "Hello" })).toEqual({
    ok: true,
  });
  expect(fetch).toHaveBeenCalledWith("/api/example", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: '{"title":"Hello"}',
  });
});
it("parses API errors and reports network errors readably", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        Response.json(
          { error: { code: "not_found", message: "Missing" } },
          { status: 404 },
        ),
      ),
  );
  await expect(api("GET", "/api/example")).rejects.toMatchObject({
    name: "ApiError",
    code: "not_found",
    message: "Missing",
    status: 404,
  });
  vi.stubGlobal(
    "fetch",
    vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
  );
  await expect(api("GET", "/api/health")).rejects.toThrow(
    "Can't reach Alex on your computer",
  );
});
it("does not leak malformed HTTP error bodies", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(new Response("<html>broken</html>", { status: 502 })),
  );
  await expect(api("GET", "/api/example")).rejects.toBeInstanceOf(ApiError);
});
