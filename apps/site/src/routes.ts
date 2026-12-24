import { index, route, type RouteConfig } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("docs/*", "routes/docs.tsx"),
  route("blocks", "routes/blocks.tsx"),
  route("blocks/:id", "routes/block.tsx"),
  route("elements", "routes/elements.tsx"),
  route("elements/:type", "routes/element.tsx"),
  route("studio", "routes/studio.tsx"),
  route("changelog", "routes/changelog.tsx"),
  route("skills", "routes/skills.tsx"),
  route("404", "routes/lost.tsx", { id: "lost" }),
  route("*", "routes/lost.tsx", { id: "lost-anywhere" }),
] satisfies RouteConfig;
