import path from "node:path";
import { fileURLToPath } from "node:url";
import { readConfig } from "../config";
import { createApp } from "../app";
import { createMemoryLimits } from "../limits/store";
import { createRuntime } from "../runtime";
import { stubComplete } from "../testing/stub-provider";
import { createStaticHost } from "./files";
import { attachShutdown, listen } from "./listen";

const bundleDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(bundleDir, "../..");
const port = 3100;

const app = createApp({
  staticHost: createStaticHost(path.join(repoRoot, "web", "dist")),
  runtime: createRuntime({
    config: readConfig(
      {
        RAPIDROUTER_API_KEY: "test-stub-key",
        DAILY_BUDGET_USD: "50",
        RATE_LIMIT_PER_MINUTE: "600",
      },
      false,
    ),
    limits: createMemoryLimits(),
    completer: stubComplete,
    fetchImpl: async (input) => {
      const url = String(input);
      if (url.includes("esearch.fcgi")) {
        return new Response(JSON.stringify({ esearchresult: { idlist: ["12345678"] } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("efetch.fcgi")) {
        return new Response(
          "<PubmedArticle><PMID>12345678</PMID><ArticleTitle>Example title</ArticleTitle><AbstractText>Example abstract about a short walk.</AbstractText><PubDate><Year>2020</Year></PubDate></PubmedArticle>",
          { status: 200, headers: { "content-type": "application/xml" } },
        );
      }
      if (url.includes("eutils.ncbi.nlm.nih.gov")) {
        return new Response(JSON.stringify({ esearchresult: { idlist: [] } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("europepmc")) {
        return new Response(JSON.stringify({ resultList: { result: [] } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    },
    clientIp: () => "127.0.0.1",
  }),
});

const server = listen(app, port);
attachShutdown(server);
