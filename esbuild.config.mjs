import { createPluginBundlerPresets } from "@paperclipai/plugin-sdk/bundlers";
import esbuild from "esbuild";

const presets = createPluginBundlerPresets({ uiEntry: "src/ui/index.tsx" });

await Promise.all([
  esbuild.build(presets.esbuild.worker),
  esbuild.build(presets.esbuild.manifest),
  esbuild.build(presets.esbuild.ui),
]);

console.log("Build complete.");
