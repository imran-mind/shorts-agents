// Sample props for every scene type: the gallery in Studio, and a test that they match the schemas.
import type { SceneEntry } from "../../../src/lib/scenes.ts";

export const SAMPLE_SCENES: SceneEntry[] = [
  { line: 0, scene: "BigText", cueWord: "twice", props: { text: "One click. Two orders.", sub: "and nobody noticed" } },
  { line: 1, scene: "IconPop", cueWord: "locked", props: { icon: "lock", label: "Button disabled", badge: "Done?" } },
  {
    line: 2, scene: "Compare", cueWord: "senior",
    props: {
      left: { label: "Junior", icon: "bug", note: "Every request makes an order" },
      right: { label: "Senior", icon: "shield", note: "One key, one order" },
      winner: "right",
    },
  },
  { line: 3, scene: "NumberCounter", cueWord: "comments", props: { from: 0, to: 47, label: "review comments" } },
  { line: 4, scene: "Steps", cueWord: "retry", props: { steps: ["Tap Place Order", "Request times out", "App retries", "Two orders"] } },
  {
    line: 5, scene: "CodeBlock", cueWord: "decode",
    props: {
      title: "auth.js",
      code: ["const token = req.token;", "const user = jwt.decode(token);", "if (user.role === 'admin') {", "  next();", "}"],
      highlight: 1,
      verdict: "bad",
    },
  },
  { line: 6, scene: "QuestionCard", cueWord: "why", props: { question: "So why does it still break?" } },
  { line: 7, scene: "LoopEnd", cueWord: "look", props: { text: "And if you're wondering how I knew where to look" } },
  { line: 8, scene: "Takeaway", cueWord: "key", props: { text: "One key = one order" } },
  // E38: the gadget showcase's scenes (planned in code for that template only).
  {
    line: 9, scene: "ProductShot", cueWord: "5000",
    props: { product: "Nova X1", kind: "phone", image: null, angle: "orbit", spin: "right", callout: { name: "Battery", value: "5000 mAh", area: "battery", countTo: 5000, suffix: " mAh", decimals: 0 } },
  },
  { line: 10, scene: "SpecGrid", cueWord: "buy", props: { title: "Nova X1", specs: [{ name: "Battery", value: "5000 mAh" }, { name: "Display", value: "120 Hz" }, { name: "Camera", value: "200 MP" }, { name: "Weight", value: "187 g" }] } },
];
