import type { Config } from "@react-router/dev/config";
import { paths } from "./build/content.ts";
import { BASE } from "./build/site.ts";

export default {
  appDirectory: "src",
  buildDirectory: ".react-router/build",
  basename: BASE,
  ssr: false,
  prerender: { paths: paths(), concurrency: 4 },
} satisfies Config;
