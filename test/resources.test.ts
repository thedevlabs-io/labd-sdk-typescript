import { describe, expect, it } from "vitest";
import { CREDITS, jsonResponse, mockFetch, requestOf, testClient } from "./helpers.js";

describe("models and usage", () => {
  it("lists the models", async () => {
    const models = { object: "list", data: [{ id: "labd", object: "model", created: 1765400000, owned_by: "thedevlabs" }] };
    const fetch = mockFetch(jsonResponse(models));
    expect(await testClient(fetch).models.list()).toEqual(models);
    expect(requestOf(fetch).url).toBe("https://labd.test/v1/models");
  });

  it("retrieves the credits from /me", async () => {
    const fetch = mockFetch(jsonResponse({ credits: CREDITS }));
    expect(await testClient(fetch).usage.retrieve()).toEqual(CREDITS);
    expect(requestOf(fetch).url).toBe("https://labd.test/v1/me");
  });

  it("reads the activity with the time zone offset", async () => {
    const activity = { days: [{ day: "2026-12-11", surface: "api", turns: 2, input: 30, output: 12 }], hours: [0, 2] };
    const fetch = mockFetch(jsonResponse(activity));
    expect(await testClient(fetch).usage.activity({ offset: 330 })).toEqual(activity);
    expect(requestOf(fetch).url).toBe("https://labd.test/v1/usage/activity?offset=330");
  });
});
