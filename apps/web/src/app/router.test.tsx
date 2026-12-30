import { afterAll, describe, expect, it } from "vitest";
import { matchRoutes } from "react-router-dom";
import { router } from "./router";

describe("Arabic homepage route", () => {
  afterAll(() => router.dispose());

  it("matches /ar to the dedicated homepage route", () => {
    const matches = matchRoutes(router.routes, "/ar");
    expect(matches?.some(match => match.route.path === "ar" && Boolean(match.route.element))).toBe(true);
  });
});
