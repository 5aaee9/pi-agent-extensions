import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/client/index.tsx"],
  outDir: ".",
  clean: false,
  format: "cjs",
  platform: "browser",
  target: "es2022",
  dts: false,
  deps: { neverBundle: [/^react(\/|$)/], alwaysBundle: ["tokenx"] },
  outputOptions: {
    entryFileNames: "client.js",
    banner: [
      "window.__ModuleLoader__.load({",
      '\tid: "@indexyz/dsh-better-tps",',
      "\tfactory: (require) => {",
      "\t\tvar module = { exports: {} };",
      "\t\tvar exports = module.exports;",
    ].join("\n"),
    footer: "\t\treturn module.exports;\n\t}\n});",
  },
});
