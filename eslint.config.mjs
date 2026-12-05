// Lint config for packages/*. apps/web keeps its own eslint.config.mjs.
import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/coverage/**", "apps/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
);
