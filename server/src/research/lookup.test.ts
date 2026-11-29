import { describe, expect, it } from "vitest";
import { createApp } from "../app";
import { readConfig } from "../config";
import { createMemoryLimits } from "../limits/store";
import { createRuntime } from "../runtime";
import { clearResearchCache, RESEARCH_RELEVANCE_INSTRUCTION, xmlPlainText } from "./lookup";

describe("research lookup text", () => {
  it("decodes numeric, hex, and named XML character references in titles and abstracts", () => {
    expect(xmlPlainText("Role of &#x3b3; interferon")).toBe("Role of γ interferon");
    expect(xmlPlainText("&#947; and &#x03B3;")).toBe("γ and γ");
    expect(xmlPlainText("&quot;gamma&quot; &amp; &lt;x&gt; &apos;y&apos;")).toBe("\"gamma\" & <x> 'y'");
    expect(xmlPlainText("<i>&#x3b3;</i> level")).toBe("γ level");
    expect(xmlPlainText("keep &#x110000;")).toBe("keep &#x110000;");
  });

  it("requires the same condition, drug, or test, and relevant false when the claim names none", () => {
    expect(RESEARCH_RELEVANCE_INSTRUCTION).toContain("same condition, drug, or test");
    expect(RESEARCH_RELEVANCE_INSTRUCTION).toContain("names no condition, drug, or test");
    expect(RESEARCH_RELEVANCE_INSTRUCTION).toContain('return {"relevant":false}');
    const folded = RESEARCH_RELEVANCE_INSTRUCTION.toLowerCase();
    expect(folded).not.toContain("tuberculosis");
    expect(folded).not.toContain("6 weeks");
    expect(folded).not.toContain("blood test");
  });

  it("returns found false when the summary model says the abstracts are not the claim", async () => {
    clearResearchCache();
    const seen: { system: string; user: string }[] = [];
    let step = 0;
    const app = createApp({
      runtime: createRuntime({
        config: readConfig(
          {
            RAPIDROUTER_API_KEY: "test-stub-key",
            DAILY_BUDGET_USD: "5",
            RATE_LIMIT_PER_MINUTE: "60",
          },
          false,
        ),
        limits: createMemoryLimits(),
        clientIp: () => "203.0.113.10",
        completer: async (args) => {
          step += 1;
          seen.push({ system: args.system, user: args.user });
          const text =
            step === 1 ? JSON.stringify({ terms: ["repeat", "later"] }) : JSON.stringify({ relevant: false });
          return { text, inTokens: 2, outTokens: 2, truncated: false };
        },
        fetchImpl: async (input) => {
          const url = String(input);
          if (url.includes("esearch")) {
            return new Response(JSON.stringify({ esearchresult: { idlist: ["12345678"] } }), {
              status: 200,
              headers: { "content-type": "application/json" },
            });
          }
          return new Response(
            "<PubmedArticle><PMID>12345678</PMID><ArticleTitle>Role of &#x3b3; interferon</ArticleTitle><AbstractText>Named &quot;gamma&quot; and &#947;.</AbstractText><PubDate><Year>2020</Year></PubDate></PubmedArticle>",
            { status: 200 },
          );
        },
      }),
    });
    const response = await app.request("http://127.0.0.1/api/research/lookup", {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-ip": "203.0.113.10" },
      body: JSON.stringify({ language: "en", claim: "Repeat it later." }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ found: false });
    const summary = seen[1];
    expect(summary?.system).toContain(RESEARCH_RELEVANCE_INSTRUCTION);
    expect(summary?.system).toContain("names no condition, drug, or test");
    expect(summary?.user).toContain("γ interferon");
    expect(summary?.user).toContain("gamma");
    expect(summary?.user).not.toContain("&#x3b3;");
    expect(summary?.user).not.toContain("&#947;");
    expect(summary?.user).not.toContain("&quot;");
  });
});
