import { renderPreview } from "./render-harness.mjs";
await renderPreview({
  entry: "knowledge-map.preview.tsx",
  name: "knowledge-map-preview",
  queries: ["", "?empty=1", "?busy=1"],
  outDir: process.argv[2],
});
