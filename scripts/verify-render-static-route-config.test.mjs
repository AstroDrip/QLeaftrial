import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyStaticRouteConfig } from "./verify-render-static-route-config.mjs";

const apiOrigin = "https://qleaves-staging-api.onrender.com";
const routeRows = [
  ["/api/*", `${apiOrigin}/api/*`], ["/sitemap.xml", `${apiOrigin}/sitemap.xml`],
  ["/ar", `${apiOrigin}/ar`], ["/about", `${apiOrigin}/about`], ["/services", `${apiOrigin}/services`],
  ["/privacy", `${apiOrigin}/privacy`], ["/terms", `${apiOrigin}/terms`], ["/shipping-returns", `${apiOrigin}/shipping-returns`],
  ["/shop", `${apiOrigin}/shop`],
  ["/green-spaces", `${apiOrigin}/green-spaces`], ["/green-spaces/*", `${apiOrigin}/green-spaces/*`],
  ["/blog", `${apiOrigin}/blog`], ["/blog/*", `${apiOrigin}/blog/*`],
  ["/plants/*", `${apiOrigin}/plants/*`],
  ["/media/plants/house-plant.jpg", "/media/plants/schefflera-640.webp"],
  ["/media/plants/fiddle-leaf-fig.jpg", "/media/plants/schefflera-640.webp"],
  ["/media/plants/snake-plant.jpg", "/media/plants/sansevieria-snake-plant-big-size-640.webp"],
  ["/media/plants/monstera-deliciosa.jpg", "/media/plants/monstera-deliciosa-big-size-120-cm-640.webp"],
  ["/media/plants/aloe-vera.jpg", "/media/plants/aloe-vera-640.webp"],
  ["/media/plants/peace-lily.jpg", "/media/plants/peace-lily-big-size-640.webp"],
  ["/*", `${apiOrigin}/*`],
];
function yaml(rows = routeRows) {
  return `services:\n  - type: web\n    name: qleaves-staging-web\n    runtime: static\n    routes:\n${rows.map(([source, destination]) => `      - type: rewrite\n        source: ${source}\n        destination: ${destination}`).join("\n")}\n    envVars:\n      - key: QLEAVES_STAGING_API_ORIGIN\n        sync: false\n  - type: web\n    name: qleaves-staging-api\n    runtime: node\n`;
}

test("accepts the complete reviewed route table when all external rewrites match the configured API origin", () => {
  assert.deepEqual(verifyStaticRouteConfig(yaml(), apiOrigin), {
    apiOrigin, externalRewriteCount: 15, imageAliasCount: 6, routeCount: 21,
  });
});

test("rejects any API, SEO or catch-all rewrite that points to a different origin", () => {
  const wrong = routeRows.map(([source, destination]) => source === "/shop" ? [source, destination.replace("qleaves-staging-api", "other-api")] : [source, destination]);
  assert.throws(() => verifyStaticRouteConfig(yaml(wrong), apiOrigin), /does not target the configured Render API origin/);
});

test("rejects a missing, reordered, duplicated or unexpected external rewrite", () => {
  assert.throws(() => verifyStaticRouteConfig(yaml(routeRows.filter(([source]) => source !== "/api/*")), apiOrigin), /missing, duplicated, reordered or unexpected/);
  const reordered = [...routeRows];
  [reordered[0], reordered[1]] = [reordered[1], reordered[0]];
  assert.throws(() => verifyStaticRouteConfig(yaml(reordered), apiOrigin), /missing, duplicated, reordered or unexpected/);
  assert.throws(() => verifyStaticRouteConfig(yaml([...routeRows, routeRows[0]]), apiOrigin), /Duplicate Static Site rewrite source/);
});

test("rejects destination path drift, insecure origins and non-exact origins", () => {
  const wrongPath = routeRows.map(([source, destination]) => source === "/blog/*" ? [source, `${apiOrigin}/blog/`] : [source, destination]);
  assert.throws(() => verifyStaticRouteConfig(yaml(wrongPath), apiOrigin), /changes the forwarded path/);
  assert.throws(() => verifyStaticRouteConfig(yaml(), "http://qleaves-staging-api.onrender.com"), /exact HTTPS/);
  assert.throws(() => verifyStaticRouteConfig(yaml(), `${apiOrigin}/path`), /exact HTTPS/);
});

test("rejects an unreviewed local rewrite even when external routes and image aliases still match", () => {
  const unexpected = [
    ...routeRows.slice(0, -1),
    ["/robots.txt", "/robots.txt"],
    routeRows.at(-1),
  ];

  assert.throws(
    () => verifyStaticRouteConfig(yaml(unexpected), apiOrigin),
    /Unexpected Static Site rewrite count/,
  );
});

test("rejects a changed legacy image alias target or catch-all order", () => {
  const wrongImage = routeRows.map(([source, destination]) => source === "/media/plants/aloe-vera.jpg" ? [source, "/media/plants/wrong.webp"] : [source, destination]);
  assert.throws(() => verifyStaticRouteConfig(yaml(wrongImage), apiOrigin), /unexpected target/);
  const wrongOrder = [...routeRows];
  [wrongOrder[wrongOrder.length - 1], wrongOrder[wrongOrder.length - 2]] = [wrongOrder[wrongOrder.length - 2], wrongOrder[wrongOrder.length - 1]];
  assert.throws(() => verifyStaticRouteConfig(yaml(wrongOrder), apiOrigin), /catch-all rewrite must remain the final/);
});
