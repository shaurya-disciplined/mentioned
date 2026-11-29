import {
  apiError,
  parseTaskResponse,
  RESEARCH_FRAMING,
  SOURCE_YEAR_MAX,
  SOURCE_YEAR_MIN,
  TITLE_MAX_CHARS,
  type ApiError,
  type TaskRequestOf,
  type TaskResponseOf,
} from "@mentioned/core/contract";
import { extractJson } from "../provider/json";
import { askModels, type AskFail, type Runtime } from "../runtime";
import { claimsSafe, echoedInstruction, foldText } from "../tasks/ground";
import { dataMessage, systemPrompt, taskNote } from "../tasks/prompts";

/** Tells the summary model when an abstract matches the claim. It does not name one claim. */
export const RESEARCH_RELEVANCE_INSTRUCTION = [
  "Summarise only these abstracts for the claim in the data.",
  "An abstract counts only when it addresses the same condition, drug, or test the claim names.",
  "Prefer human studies and reviews over animal or lab studies.",
  "If the claim names no condition, drug, or test, return {\"relevant\":false}.",
  "If no abstract addresses that same condition, drug, or test, return {\"relevant\":false}.",
  "If one does, return {\"relevant\":true,\"summary\":\"...\",\"pmids\":[\"...\"]} where summary is 2 to 4 short, plain sentences written directly in everyday language with NO PMID numbers, study ids, confidence intervals, p-values, odds ratios, or runs of statistics (sources are listed separately).",
  "Every pmid must be one of the abstracts.",
].join(" ");

const CACHE_MAX = 64;
const DEFAULT_PACE_MS = 350;
const DEFAULT_DEADLINE_MS = 70_000;

type Abstract = { pmid: string; title: string; year: number; text: string };

const cache = new Map<string, Abstract[]>();

export function clearResearchCache(): void {
  cache.clear();
}

function remember(key: string, value: Abstract[]): void {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, value);
  while (cache.size > CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

function pace(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function row(value: unknown): Record<string, unknown> | null {
  if (typeof value === "string") {
    const parsed = extractJson(value);
    return typeof parsed === "object" ? row(parsed) : null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function unwrap(value: unknown): Record<string, unknown> | null {
  const record = row(value);
  if (!record) return null;
  for (const key of ["arguments", "input", "data", "result", "output"]) {
    const nested = row(record[key]);
    if (nested) return nested;
  }
  return record;
}

function validTerms(claim: string, raw: unknown): string[] | null {
  const terms = row(raw)?.terms;
  if (!Array.isArray(terms)) return null;
  const claimFold = foldText(claim);
  const out: string[] = [];
  for (const term of terms) {
    if (typeof term !== "string") return null;
    const trimmed = term.trim();
    if (trimmed.length < 2 || trimmed.length > 40) return null;
    if (foldText(trimmed) === claimFold) return null;
    out.push(trimmed);
  }
  if (out.length < 1 || out.length > 3) return null;
  if (foldText(out.join(" ")) === claimFold) return null;
  return out;
}

const XML_NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function xmlCodePoint(code: number): string | null {
  if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return null;
  if (code >= 0xd800 && code <= 0xdfff) return null;
  return String.fromCodePoint(code);
}

/** Titles and abstracts from PubMed. Tags become spaces. Character references are decoded once. */
export function xmlPlainText(value: string): string {
  const withoutTags = value.replace(/<[^>]+>/g, " ");
  const decoded = withoutTags.replace(
    /&(?:#(\d+)|#x([0-9a-fA-F]+)|([A-Za-z][A-Za-z0-9]*));/g,
    (whole, dec: string | undefined, hex: string | undefined, name: string | undefined) => {
      if (dec !== undefined) return xmlCodePoint(Number(dec)) ?? whole;
      if (hex !== undefined) return xmlCodePoint(Number.parseInt(hex, 16)) ?? whole;
      if (name !== undefined && Object.hasOwn(XML_NAMED, name)) return XML_NAMED[name] ?? whole;
      return whole;
    },
  );
  return decoded.replace(/\s+/g, " ").trim();
}

function clipTitle(value: string): string | null {
  if (value.length < 1) return null;
  if (value.length <= TITLE_MAX_CHARS) return value;
  const cut = value.slice(0, TITLE_MAX_CHARS).trim();
  return cut.length > 0 ? cut : null;
}

function pmidOk(value: string): boolean {
  return /^[1-9]\d{0,8}$/.test(value);
}

function yearOk(value: number): boolean {
  return Number.isInteger(value) && value >= SOURCE_YEAR_MIN && value <= SOURCE_YEAR_MAX;
}

function pubmedScore(part: string): number {
  let score = 0;
  if (/<DescriptorName[^>]*>\s*Humans\s*<\/DescriptorName>/i.test(part)) score += 2;
  if (/<PublicationType[^>]*>[^<]*(?:Meta-Analysis|Systematic Review|Review|Clinical Trial|Randomized Controlled Trial)[^<]*<\/PublicationType>/i.test(part)) {
    score += 2;
  }
  if (/<DescriptorName[^>]*>\s*Animals\s*<\/DescriptorName>/i.test(part) && score === 0) score -= 1;
  return score;
}

function fromPubmed(xml: string): Abstract[] {
  const ranked: { abstract: Abstract; score: number; order: number }[] = [];
  let order = 0;
  for (const part of xml.split(/<PubmedArticle[\s>]/i).slice(1)) {
    const pmid = /<PMID[^>]*>(\d+)<\/PMID>/i.exec(part)?.[1];
    const title = clipTitle(xmlPlainText(/<ArticleTitle>([\s\S]*?)<\/ArticleTitle>/i.exec(part)?.[1] ?? ""));
    const year = Number(/<Year>(\d{4})<\/Year>/i.exec(part)?.[1] ?? "");
    const text = xmlPlainText(
      [...part.matchAll(/<AbstractText[^>]*>([\s\S]*?)<\/AbstractText>/gi)].map((match) => match[1] ?? "").join(" "),
    );
    if (!pmid || !pmidOk(pmid) || !title || !yearOk(year) || text.length < 1) continue;
    ranked.push({
      abstract: { pmid, title, year, text: text.slice(0, 2_000) },
      score: pubmedScore(part),
      order,
    });
    order += 1;
  }
  ranked.sort((left, right) => right.score - left.score || left.order - right.order);
  return ranked.slice(0, 6).map((item) => item.abstract);
}

function fromEurope(body: unknown): Abstract[] {
  const result = row(row(body)?.resultList)?.result;
  if (!Array.isArray(result)) return [];
  const out: Abstract[] = [];
  for (const item of result) {
    const record = row(item);
    const pmid = typeof record?.pmid === "string" ? record.pmid : "";
    const title = clipTitle(typeof record?.title === "string" ? xmlPlainText(record.title) : "");
    const year = Number(record?.pubYear ?? "");
    const text = typeof record?.abstractText === "string" ? xmlPlainText(record.abstractText) : "";
    if (!pmidOk(pmid) || !title || !yearOk(year) || text.length < 1) continue;
    out.push({ pmid, title, year, text: text.slice(0, 2_000) });
    if (out.length >= 6) break;
  }
  return out;
}

async function getJson(runtime: Runtime, url: string, signal: AbortSignal): Promise<unknown> {
  const response = await runtime.fetchImpl(url, { method: "GET", redirect: "manual", signal, headers: { accept: "application/json" } });
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    throw new Error("redirect");
  }
  if (!response.ok) throw new Error("status");
  return response.json();
}

async function getText(runtime: Runtime, url: string, signal: AbortSignal): Promise<string> {
  const response = await runtime.fetchImpl(url, { method: "GET", redirect: "manual", signal, headers: { accept: "application/xml" } });
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    throw new Error("redirect");
  }
  if (!response.ok) throw new Error("status");
  return response.text();
}

async function fetchAbstracts(
  runtime: Runtime,
  terms: readonly string[],
  signal: AbortSignal,
  paceMs: number,
): Promise<Abstract[]> {
  const query = encodeURIComponent(terms.join(" "));
  const search = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=8&sort=relevance&term=${query}&tool=mentioned`;
  await pace(paceMs);
  const found = await getJson(runtime, search, signal);
  const ids = row(row(found)?.esearchresult)?.idlist;
  const pmids = Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string" && pmidOk(id)).slice(0, 8) : [];
  if (pmids.length > 0) {
    await pace(paceMs);
    const xml = await getText(
      runtime,
      `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&rettype=abstract&retmode=xml&id=${pmids.join(",")}&tool=mentioned`,
      signal,
    );
    const abstracts = fromPubmed(xml).filter((item) => pmids.includes(item.pmid));
    if (abstracts.length > 0) return abstracts;
  }
  const europe = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${query}&format=json&pageSize=6&resultType=core`;
  const body = await getJson(runtime, europe, signal);
  return fromEurope(body);
}

type Call = { inTokens: number; outTokens: number };

async function once(
  runtime: Runtime,
  model: string,
  system: string,
  user: string,
  maxTokens: number,
  signal: AbortSignal,
  deadline: number,
): Promise<import("../runtime").AskOk | AskFail> {
  const left = deadline - runtime.now();
  if (left < 1_000) return { ok: false };
  return askModels(runtime, [model], {
    backup: false,
    system,
    user,
    maxTokens,
    audioSeconds: 0,
    timeoutMs: Math.min(25_000, left),
    signal,
  });
}

function acceptSummary(
  request: TaskRequestOf<"researchLookup">,
  abstracts: readonly Abstract[],
  raw: Record<string, unknown> | null,
): TaskResponseOf<"researchLookup"> | null {
  if (!raw || typeof raw.relevant !== "boolean") return null;
  if (!raw.relevant) {
    const empty = parseTaskResponse("researchLookup", request, { found: false });
    return empty.ok ? empty.data : null;
  }
  const summaryText = typeof raw.summary === "string" ? raw.summary.trim() : "";
  if (summaryText.length === 0 || claimsSafe(summaryText) || echoedInstruction(summaryText)) return null;
  const allowed = new Map(abstracts.map((item) => [item.pmid, item]));
  const pmids = Array.isArray(raw.pmids)
    ? raw.pmids.filter((id): id is string => typeof id === "string" && allowed.has(id))
    : [];
  const unique = [...new Set(pmids)];
  if (unique.length === 0) return null;
  let summary = summaryText;
  if (!summary.includes("doctor") && !summary.includes("डॉक्टर")) summary = `${summary} ${RESEARCH_FRAMING}`.trim();
  const sources = unique.flatMap((pmid) => {
    const item = allowed.get(pmid);
    if (!item) return [];
    return [{ pmid, title: item.title, year: item.year, link: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/` }];
  });
  const parsed = parseTaskResponse("researchLookup", request, { found: true, summary, sources });
  return parsed.ok ? parsed.data : null;
}

export async function lookupResearch(
  runtime: Runtime,
  request: TaskRequestOf<"researchLookup">,
  signal: AbortSignal,
  options?: { paceMs?: number; deadlineMs?: number },
): Promise<{ ok: true; data: TaskResponseOf<"researchLookup">; inTokens: number; outTokens: number } | { ok: false; error: ApiError }> {
  const paceMs = options?.paceMs ?? DEFAULT_PACE_MS;
  const deadline = runtime.now() + (options?.deadlineMs ?? DEFAULT_DEADLINE_MS);
  const tokens: Call = { inTokens: 0, outTokens: 0 };
  const system = systemPrompt("researchLookup", request.language, taskNote("researchLookup"));
  let terms: string[] | null = null;
  for (let attempt = 0; attempt < 2 && !terms; attempt += 1) {
    const model = attempt === 0 ? runtime.config.primaryModel : runtime.config.backupModel;
    const asked = await once(
      runtime,
      model,
      system,
      dataMessage({ claim: request.claim }, "Derive search terms from the claim."),
      1_024,
      signal,
      deadline,
    );
    if (!asked.ok) {
      if (asked.aborted || asked.retryAfterSeconds !== undefined || attempt === 1) {
        return { ok: false, error: asked.retryAfterSeconds === undefined ? apiError("ai_busy") : apiError("ai_busy", asked.retryAfterSeconds) };
      }
      continue;
    }
    tokens.inTokens += asked.inTokens;
    tokens.outTokens += asked.outTokens;
    if (!asked.truncated) terms = validTerms(request.claim, unwrap(extractJson(asked.text)));
  }
  if (!terms) return { ok: false, error: apiError("ai_busy") };
  const key = `${request.language}|${foldText(terms.join("|"))}`;
  let abstracts = cache.get(key);
  if (!abstracts) {
    try {
      abstracts = await fetchAbstracts(runtime, terms, signal, paceMs);
      if (abstracts.length === 0 && terms.length > 1) {
        const first = terms[0];
        if (first) abstracts = await fetchAbstracts(runtime, [first], signal, paceMs);
      }
    } catch {
      return { ok: false, error: apiError("ai_busy") };
    }
    remember(key, abstracts);
  }
  if (abstracts.length === 0) {
    const empty = parseTaskResponse("researchLookup", request, { found: false });
    return empty.ok ? { ok: true, data: empty.data, ...tokens } : { ok: false, error: apiError("ai_busy") };
  }
  const summarySystem = systemPrompt(
    "researchLookup",
    request.language,
    `${RESEARCH_RELEVANCE_INSTRUCTION} ${RESEARCH_FRAMING}`,
  );
  const summaryPrompt = dataMessage(
    {
      claim: request.claim,
      abstracts: abstracts.map((item) => ({ pmid: item.pmid, title: item.title, year: item.year, text: item.text })),
    },
    "Say whether these abstracts address the same condition, drug, or test as the claim. If the claim names no condition, drug, or test, return {\"relevant\":false}. Do not add facts that are not in the abstracts.",
  );
  const repairNote =
    "The previous reply was unusable. Return {\"relevant\":true,\"summary\":\"...\",\"pmids\":[\"...\"]} with at least one valid pmid from the abstracts, or {\"relevant\":false}.";
  let accepted: TaskResponseOf<"researchLookup"> | null = null;
  for (let attempt = 0; attempt < 2 && !accepted; attempt += 1) {
    const model = attempt === 0 ? runtime.config.primaryModel : runtime.config.backupModel;
    const asked = await once(
      runtime,
      model,
      summarySystem,
      attempt === 0 ? summaryPrompt : `${summaryPrompt}\n${repairNote}`,
      2_500,
      signal,
      deadline,
    );
    if (!asked.ok) {
      if (asked.aborted || asked.retryAfterSeconds !== undefined || attempt === 1) {
        return { ok: false, error: asked.retryAfterSeconds === undefined ? apiError("ai_busy") : apiError("ai_busy", asked.retryAfterSeconds) };
      }
      continue;
    }
    tokens.inTokens += asked.inTokens;
    tokens.outTokens += asked.outTokens;
    if (!asked.truncated) {
      accepted = acceptSummary(request, abstracts, unwrap(extractJson(asked.text)));
    }
  }
  if (!accepted) return { ok: false, error: apiError("ai_busy") };
  return { ok: true, data: accepted, ...tokens };
}
