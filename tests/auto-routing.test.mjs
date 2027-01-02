import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// server.mjs starts an HTTP listener when imported. Test the actual routing
// declarations without starting a server or calling a provider.
const backends = [
  {
    name: "Cloudflare Worker",
    source: readFileSync(new URL("../cloudflare-worker/worker.js", import.meta.url), "utf8"),
    targetEnd: "function classifyProviderStatus(",
    call: "resolveAutoModel(messages, mode, think, hasImage, env)",
  },
  {
    name: "Cloud Run",
    source: readFileSync(new URL("../server.mjs", import.meta.url), "utf8"),
    targetEnd: "const CODING_REGEX =",
    call: "resolveAutoModel(messages, mode, think, hasImage)",
  },
];

function sliceBetween(source, from, to) {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start + from.length);
  assert.ok(start >= 0 && end > start, `Cannot locate routing declarations: ${from} … ${to}`);
  return source.slice(start, end);
}

function loadRouter(backend) {
  const target = sliceBetween(backend.source, "function getDeepSeekTarget(", backend.targetEnd);
  const routing = sliceBetween(backend.source, "const CODING_REGEX =", "const VOICE_PROFILES =");
  return new vm.Script(`${target}\n${routing}\n${backend.call}`);
}

const allProviders = {
  DEEPSEEK_API_KEY: "test-deepseek",
  NVIDIA_API_KEY: "test-nvidia",
  GEMINI_API_KEY: "test-gemini",
};
const withoutDeepSeek = { NVIDIA_API_KEY: "test-nvidia", GEMINI_API_KEY: "test-gemini" };
const geminiOnly = { GEMINI_API_KEY: "test-gemini" };
const nvidiaOnly = { NVIDIA_API_KEY: "test-nvidia" };
const openRouter = { ...withoutDeepSeek, OPENROUTER_API_KEY: "test-openrouter" };
const user = (content) => ({ role: "user", content });
const fast = ["qwen4", "auto-qwen4-fast", false];
const code = ["deepseek", "auto-deepseek-code", false];
const reason = ["deepseek", "auto-deepseek-reasoning", true];
const search = ["gemini", "auto-gemini-search", false];
const write = ["gemini", "auto-gemini-write", false];
const image = ["gemini", "auto-gemini-image", false];
const vision = ["gemini", "auto-gemini-vision", false];

const scenarios = [
  { name: "casual greeting", input: "Hello!", expected: fast },
  { name: "coding keyword", input: "Write a Python function", expected: code },
  { name: "fenced code", input: "```\nx = 1\n```", expected: code },
  { name: "explicit code mode", input: "Hello!", mode: "code", expected: code },
  { name: "math prompt", input: "Solve this equation", expected: reason },
  { name: "thinking toggle", input: "Hello!", think: true, expected: reason },
  { name: "coding and reasoning", input: "Explain the algorithm's time complexity", expected: reason },
  { name: "latest news", input: "Latest news", expected: search },
  { name: "explicit search mode", input: "Hello!", mode: "search", expected: search },
  { name: "search overrides code while preserving thinking", input: "debug Python", mode: "search", think: true, expected: ["gemini", "auto-gemini-search", true] },
  { name: "write an email", input: "Write an email", expected: write },
  { name: "summarize text", input: "Summarize this", expected: write },
  { name: "explicit write mode", input: "Hello!", mode: "write", expected: write },
  { name: "explicit image mode", input: "Draw a cat", mode: "image", expected: image },
  { name: "attached image", input: "Describe this", hasImage: true, expected: vision },
  { name: "image mode overrides code while preserving thinking", input: "debug Python", mode: "image", think: true, expected: ["gemini", "auto-gemini-image", true] },
  { name: "OpenRouter substitutes for DeepSeek", input: "Python function", env: openRouter, expected: code },
  { name: "coding falls back to Qwen", input: "Python function", env: withoutDeepSeek, expected: ["qwen4", "auto-qwen4-fallback", false] },
  { name: "reasoning falls back to Qwen", input: "Solve the equation", env: withoutDeepSeek, expected: ["qwen4", "auto-qwen4-fallback", true] },
  { name: "coding falls back to Gemini without NVIDIA", input: "Python function", env: geminiOnly, expected: ["gemini", "auto-gemini", false] },
  { name: "reasoning falls back to Gemini without NVIDIA", input: "Hello!", think: true, env: geminiOnly, expected: ["gemini", "auto-gemini", true] },
  { name: "greeting falls back to Gemini without NVIDIA", input: "Hello!", env: geminiOnly, expected: ["gemini", "auto-gemini", false] },
  { name: "no provider configured retains Gemini route", input: "Hello!", env: {}, expected: ["gemini", "auto-gemini", false] },
  { name: "writing without Gemini falls back to Qwen", input: "Summarize this", env: nvidiaOnly, expected: fast },
  { name: "search keyword without Gemini falls back to Qwen", input: "Latest news", env: nvidiaOnly, expected: fast },
  { name: "image attachment without Gemini falls back to Qwen", input: "Describe this", hasImage: true, env: nvidiaOnly, expected: fast },
  { name: "explicit search keeps its route without Gemini", input: "Hello!", mode: "search", env: nvidiaOnly, expected: search },
  { name: "previous assistant and user messages do not choose route", messages: [user("Python function"), { role: "assistant", content: "Solve the equation" }, user("Hello!")], expected: fast },
  { name: "multimodal content text is inspected", messages: [user([{ type: "text", text: "Python" }, { type: "text", text: "function" }])], expected: code },
  { name: "non-text attachment is ignored as routing text", messages: [user([{ type: "image_url", image_url: { url: "Python function" } }])], hasImage: true, expected: vision },
  { name: "absent messages", messages: null, expected: fast },
  { name: "assistant-only history", messages: [{ role: "assistant", content: "Python function" }], expected: fast },
];

for (const backend of backends) {
  const script = loadRouter(backend);
  for (const scenario of scenarios) {
    test(`${backend.name}: ${scenario.name}`, () => {
      const env = { ...(scenario.env ?? allProviders) };
      const messages = Object.hasOwn(scenario, "messages") ? scenario.messages : [user(scenario.input)];
      const route = script.runInNewContext({
        process: { env },
        env,
        messages,
        mode: scenario.mode ?? "default",
        think: scenario.think ?? false,
        hasImage: scenario.hasImage ?? false,
      }, { timeout: 500 });
      assert.deepEqual([route.model, route.route, route.useThinking], scenario.expected);
    });
  }
}
