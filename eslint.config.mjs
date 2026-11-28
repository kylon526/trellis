import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const withRestrictedImports = (patterns = []) => [
  "error",
  {
    patterns,
  },
];

const executionCrossDomainImports = {
  group: [
    "@/src/features/platform/*",
    "@/src/features/authoring/types",
    "@/src/features/authoring/*",
    "@/src/features/authoring/*/**",
    // Published server-only release API; its internals remain private.
    "!@/src/features/authoring/releases",
    "@/src/features/capabilities/errors",
    "@/src/features/capabilities/http",
    "@/src/features/capabilities/types",
    "@/src/features/capabilities/*",
    "@/src/features/capabilities/*/**",
  ],
  message:
    "Import cross-domain APIs through published feature roots or public subfeatures only.",
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["src/**/*.{js,jsx,ts,tsx}"],
    rules: {
      "no-alert": "error",
      "no-restricted-imports": withRestrictedImports(),
    },
  },
  {
    files: [
      "src/app/**/*.{js,jsx,ts,tsx}",
      "src/components/layout/**/*.{js,jsx,ts,tsx}",
      "src/components/ui/**/*.{js,jsx,ts,tsx}",
    ],
    rules: {
      "no-restricted-imports": withRestrictedImports([
        {
          group: ["@/src/features/*/*/*", "@/src/features/*/*/*/**"],
          message:
            "Import from a feature root or one-level public subfeature entrypoint instead of deep feature internals.",
        },
        {
          group: [
            "@/src/features/platform/*",
            "@/src/features/authoring/types",
            "@/src/features/capabilities/errors",
            "@/src/features/capabilities/http",
            "@/src/features/capabilities/types",
            "@/src/features/execution/types",
          ],
          message:
            "Import from the feature root or a public subfeature entrypoint instead of internal feature modules.",
        },
      ]),
    },
  },
  {
    files: ["src/features/authoring/**/*.{js,jsx,ts,tsx}"],
    rules: {
      "no-restricted-imports": withRestrictedImports([
        {
          group: ["@/src/features/platform/*"],
          message: "Import platform APIs from '@/src/features/platform'.",
        },
        {
          group: [
            "@/src/features/capabilities/errors",
            "@/src/features/capabilities/http",
            "@/src/features/capabilities/types",
            "@/src/features/capabilities/*/*",
            "@/src/features/capabilities/*/*/**",
          ],
          message:
            "Import capabilities through '@/src/features/capabilities' or its public subfeatures.",
        },
        {
          group: [
            "@/src/features/execution/types",
            "@/src/features/execution/*/*",
            "@/src/features/execution/*/*/**",
          ],
          message:
            "Import execution APIs through '@/src/features/execution' or its public subfeatures.",
        },
      ]),
    },
  },
  {
    files: ["src/features/capabilities/**/*.{js,jsx,ts,tsx}"],
    rules: {
      "no-restricted-imports": withRestrictedImports([
        {
          group: ["@/src/features/platform/*"],
          message: "Import platform APIs from '@/src/features/platform'.",
        },
        {
          group: [
            "@/src/features/authoring/types",
            "@/src/features/authoring/*/*",
            "@/src/features/authoring/*/*/**",
          ],
          message:
            "Import authoring APIs through '@/src/features/authoring' or its public subfeatures.",
        },
        {
          group: [
            "@/src/features/execution/types",
            "@/src/features/execution/*/*",
            "@/src/features/execution/*/*/**",
          ],
          message:
            "Import other domains through their published roots or one-level public subfeatures only.",
        },
      ]),
    },
  },
  {
    files: ["src/features/execution/**/*.{js,jsx,ts,tsx}"],
    rules: {
      "no-restricted-imports": withRestrictedImports([executionCrossDomainImports]),
    },
  },
  {
    // Skills run deterministically on the in-house executor; their only model
    // calls are Tool steps through the direct provider adapter. This block
    // replaces the execution block's rule for these files, so it repeats it.
    files: ["src/features/execution/skills/**/*.{js,jsx,ts,tsx}"],
    rules: {
      "no-restricted-imports": withRestrictedImports([
        executionCrossDomainImports,
        {
          group: ["@langchain/*", "langchain", "langchain/*"],
          message:
            "The Skills runtime does not use LangChain or LangGraph. Call models through '@/src/features/execution/shared/openai-responses' and run graphs with 'skills/runtime/graph-runner.ts'.",
        },
      ]),
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Generated Playwright reports and test artifacts.
    "playwright-report/**",
    "test-results/**",
    // Repository-local tool caches restored by CI.
    ".cache/**",
  ]),
]);

export default eslintConfig;
