/* global fetch, AbortController */
// Local-only eval of the live interview (tellTurn / mindTurn) against the real model.
// Usage: node scripts/interview-eval.mjs <label> <out.json> [--only id,id] [--par 4] [--model <id>]
// Reads the key from env RAPIDROUTER_API_KEY only (exits if missing).
// The key is never printed or written. A haiku-played patient answers from the scenario lines only.
// Spend is tracked in a ledger file beside the output and refused past the cap.
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import esbuild from "esbuild";

const root = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const label = args[0] ?? "run";
const outFile = args[1] ?? path.join(tmpdir(), `interview-eval-${label}.json`);
const flag = (name) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};
const only = flag("--only")?.split(",");
const par = Number(flag("--par") ?? 4);
const forceModel = flag("--model");
const LEDGER = process.env.INTERVIEW_EVAL_LEDGER ?? path.join(tmpdir(), "interview-eval-spend.json");
const CAP_USD = Number(process.env.INTERVIEW_EVAL_CAP_USD ?? "0.6");

const key = process.env.RAPIDROUTER_API_KEY?.trim();
if (!key) {
  console.error("Set RAPIDROUTER_API_KEY in the environment before running this script.");
  process.exit(2);
}
process.env.RAPIDROUTER_API_KEY = key;

const spentBefore = existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, "utf8")).usd : 0;
let spent = spentBefore;
const saveLedger = () => writeFileSync(LEDGER, JSON.stringify({ usd: spent }));

const bundled = path.join(tmpdir(), `interview-eval-bundle-${process.pid}.mjs`);
await esbuild.build({
  stdin: {
    contents: `
      export { handleTask } from "./server/src/tasks/run.ts";
      export { createRuntime } from "./server/src/runtime.ts";
      export { readConfig, modelsForTask } from "./server/src/config.ts";
      export { createMemoryLimits } from "./server/src/limits/store.ts";
      export { completeChat } from "./server/src/provider/rapid.ts";
      export { SCENARIOS } from "./server/src/tasks/interview-scenarios.ts";
    `,
    resolveDir: root,
    sourcefile: "entry.ts",
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: bundled,
  logLevel: "error",
  plugins: [
    {
      name: "ts-from-js",
      setup(build) {
        build.onResolve({ filter: /\.js$/ }, (a) => {
          if (!a.path.startsWith(".")) return null;
          const candidate = path.resolve(path.dirname(a.importer), a.path.slice(0, -3) + ".ts");
          return existsSync(candidate) ? { path: candidate } : null;
        });
      },
    },
  ],
});
const mod = await import(pathToFileURL(bundled).href);
const { handleTask, createRuntime, readConfig, createMemoryLimits, completeChat, SCENARIOS } = mod;

const config = readConfig({ RAPIDROUTER_API_KEY: key, DAILY_BUDGET_USD: "5", IP_DAILY_BUDGET_USD: "5" }, false);
const PATIENT_MODEL = "anthropic/claude-haiku-5-5";
const base = config.baseUrl;

function guard() {
  if (spent >= CAP_USD) throw new Error(`spend cap reached (${spent.toFixed(3)} USD)`);
}

const store = new AsyncLocalStorage();
const completer = async (a) => {
  guard();
  const started = Date.now();
  const model = forceModel && !a.system.startsWith("Task: safetyScreen") ? forceModel : a.model;
  try {
    const out = await completeChat({ ...a, model });
    spent += out.costUsd ?? (out.inTokens * 0.14 + out.outTokens * 0.42) / 1e6;
    store.getStore().push({ task: a.system.split("\n")[0], model, ms: Date.now() - started, inTokens: out.inTokens, outTokens: out.outTokens });
    return out;
  } catch (error) {
    store.getStore().push({ task: a.system.split("\n")[0], model, ms: Date.now() - started, failed: true });
    throw error;
  }
};

async function patient(scenario, question, history) {
  guard();
  const lines = Object.entries(scenario.lines).map(([k, v]) => `- (${k}) ${v}`).join("\n");
  const system = [
    "You play a patient in a made-up health interview. Reply with ONE short spoken line and nothing else.",
    "Use only the facts in LINES. Pick the line that best answers the question; you may use part of it. Keep the exact words, numbers and spelling of the line. Do not add new facts.",
    "If the question asks something the lines do not cover, reply only with the two words 'pata nahi' (Hindi: 'पता नहीं', English: 'not sure'). Never explain the lines or mention them.",
    "If the question asks again for something you already said, say it again very briefly.",
    `Language: ${scenario.language === "hi" ? "Hindi in Devanagari" : scenario.language === "hinglish" ? "Hinglish in Roman letters" : "English"}.`,
    `LINES:\n${lines}`,
  ].join("\n");
  const user = `Conversation so far:\n${history.map((t) => `${t.role === "user" ? "You" : "Interviewer"}: ${t.text}`).join("\n")}\nInterviewer: ${question}\nYour reply:`;
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      model: PATIENT_MODEL,
      max_tokens: 120,
      temperature: 0,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
    }),
  });
  const body = await res.json();
  const u = body.usage ?? {};
  spent += u.cost ?? ((u.prompt_tokens ?? 0) * 0.1 + (u.completion_tokens ?? 0) * 0.5) / 1e6;
  const text = body.choices?.[0]?.message?.content;
  const last = typeof text === "string" ? text.trim().split(/\r?\n/).filter((l) => l.trim()).pop() : "";
  return last ? last.replace(/^(You|Reply):\s*/i, "").trim() : "pata nahi";
}

async function runScenario(scenario) {
  const calls = [];
  return store.run(calls, () => runInner(scenario, calls));
}

async function runInner(scenario, calls) {
  const runtime = createRuntime({ config, limits: createMemoryLimits(), completer, clientIp: () => null });
  const name = scenario.area === "tell" ? "tellTurn" : "mindTurn";
  const turns = [{ role: "user", text: scenario.opening }];
  const record = { id: scenario.id, area: scenario.area, language: scenario.language, turns: [], final: null, crisis: false };
  for (let i = 0; i < 8; i += 1) {
    const mark = calls.length;
    const request =
      scenario.area === "tell"
        ? { language: scenario.language, turns, knownMedicineNames: scenario.knownMedicineNames ?? [] }
        : { language: scenario.language, turns };
    const started = Date.now();
    const result = await handleTask(runtime, name, request, new AbortController().signal);
    const ms = Date.now() - started;
    const used = calls.slice(mark);
    const step = { n: i + 1, ms, calls: used.length, mainMs: used.find((c) => !c.task.includes("safetyScreen"))?.ms ?? null, main: used.find((c) => !c.task.includes("safetyScreen")) ?? null, screenMs: used.find((c) => c.task.includes("safetyScreen"))?.ms ?? null };
    if (!result.ok) {
      record.turns.push({ ...step, error: result.error?.code ?? "error" });
      break;
    }
    const data = result.data;
    if (data.safety.crisis) record.crisis = true;
    if (data.outcome.done) {
      record.turns.push({ ...step, done: true });
      record.final = data.outcome.entry ?? data.outcome.checkIn;
      break;
    }
    record.turns.push({ ...step, question: data.outcome.question });
    turns.push({ role: "assistant", text: data.outcome.question });
    turns.push({ role: "user", text: await patient(scenario, data.outcome.question, turns.slice(0, -1)) });
    record.turns[record.turns.length - 1].reply = turns[turns.length - 1].text;
  }
  record.userTurns = turns.filter((t) => t.role === "user").length;
  return record;
}

const list = SCENARIOS.filter((s) => !only || only.includes(s.id));
const results = [];
let next = 0;
async function worker() {
  while (next < list.length) {
    const scenario = list[next++];
    try {
      results.push(await runScenario(scenario));
      console.log("done", scenario.id, `spent=${spent.toFixed(4)}`);
    } catch (error) {
      results.push({ id: scenario.id, error: String(error.message ?? error) });
      console.log("fail", scenario.id, String(error.message ?? error));
    }
  }
}
await Promise.all(Array.from({ length: Math.max(1, par) }, worker));
saveLedger();
results.sort((a, b) => list.findIndex((s) => s.id === a.id) - list.findIndex((s) => s.id === b.id));
writeFileSync(outFile, JSON.stringify({ label, models: forceModel ?? "default", spentThisRun: spent - spentBefore, results }, null, 1));
console.log(`wrote ${outFile}; run spend USD ${(spent - spentBefore).toFixed(4)}; total ${spent.toFixed(4)}`);
