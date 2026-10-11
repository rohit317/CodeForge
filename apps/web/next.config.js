import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);

const monorepoRoot = fileURLToPath(new URL("../../", import.meta.url));

// Import env files to validate at build time. Use jiti so we can load .ts files in here.
await jiti.import("./src/env");

/** @type {import("next").NextConfig} */
const config = {
  /** Required for Docker production builds */
  output: "standalone",

  /** Enables hot reloading for local packages without a build step */
  transpilePackages: [
    "@acme/api",
    "@acme/auth",
    "@acme/db",
    "@acme/ducklet-fs",
    "@acme/jobs",
    "@acme/machine-coding-content",
    "@acme/ui",
    "@acme/validators",
  ],

  /**
   * `@acme/machine-coding-content`'s loader reads problem source files off disk at
   * module-evaluation time (each `problems/<slug>/problem.ts` manifest calls
   * `loadProblem()` at the top level), so ANY server bundle that imports
   * `appRouter` — directly or via `~/trpc/server` — tries to read them when its
   * lambda cold-starts. They aren't import-traced into the build, so trace them
   * into every route that pulls in the router:
   *
   *   - `/api/trpc/**`            assembles workspaces at request time
   *   - `/problems/**`            RSC prefetch (`~/trpc/server`) — 500s on Vercel without this
   *   - `/ducklets/**`            OG metadata layout also imports `~/trpc/server`
   *
   * The root keeps their `packages/...` path so they map to `/app/...` at
   * runtime; keys use `**` because literal bracket segments (`[trpc]`,
   * `[slug]`) are parsed as glob character classes and match nothing.
   */
  outputFileTracingRoot: monorepoRoot,
  outputFileTracingIncludes: {
    "/api/trpc/**": ["../../packages/machine-coding-content/src/problems/**/*"],
    "/problems/**": ["../../packages/machine-coding-content/src/problems/**/*"],
    "/ducklets/**": ["../../packages/machine-coding-content/src/problems/**/*"],
  },

  /** We already do linting and typechecking as separate tasks in CI */
  typescript: { ignoreBuildErrors: true },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "cdn.codeforge.xyz",
        port: "",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "api.dicebear.com",
        port: "",
        pathname: "/**",
      },
    ],
  },

  /**
   * WebContainers (the ducklet runtime) require the page to be
   * cross-origin isolated. We scope these headers to the pages that actually
   * boot a container — ducklet *rooms* (`/ducklets/<id>` and nested routes)
   * and the machine-coding *solve* page — and deliberately NOT to the list /
   * catalogue / detail pages, so the rest of the app is unaffected.
   *
   * COEP is `credentialless` rather than `require-corp` so cross-origin
   * subresources without a CORP header (Google/GitHub avatars, the CDN,
   * analytics) still load — they're just fetched without credentials.
   * `credentialless` is supported in Chromium and Firefox (desktop + mobile);
   * browsers that don't honor it (e.g. Safari) simply aren't cross-origin
   * isolated, so the workspace falls back to its read/edit/collaborate mode
   * (`runtimeEnabled={false}`) instead of booting a container.
   */
  async headers() {
    const isolation = [
      { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
      { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
    ];
    return [
      // `:id+` is one-or-more segments, so `/ducklets` (list) is excluded
      // while `/ducklets/123` and `/ducklets/123/guest` are included.
      { source: "/ducklets/:id+", headers: isolation },
      // Each problem page (`/machine-coding/<slug>`) is the solve workspace and
      // boots a container; the catalogue (`/machine-coding`) has no `:slug`
      // segment and is intentionally excluded.
      { source: "/machine-coding/:slug", headers: isolation },
      // Interview rooms (`/interview/<id>`) boot a container too — without these
      // they aren't cross-origin isolated and the runtime/tests can't load.
      { source: "/interview/:id+", headers: isolation },
    ];
  },
};

export default config;
