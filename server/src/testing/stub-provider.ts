import type { CompleteArgs, Completion } from "../provider/rapid";

export const STUB_MARKER = "mentioned-test-stub-7f3a9c";

type Row = Record<string, unknown>;

function row(value: unknown): Row | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Row;
}

function readData(user: string): Row {
  const start = user.indexOf("<data>");
  const end = user.lastIndexOf("</data>");
  if (start < 0 || end <= start) return {};
  try {
    return row(JSON.parse(user.slice(start + "<data>".length, end))) ?? {};
  } catch {
    return {};
  }
}

function taskOf(system: string): string {
  const line = system.split("\n")[0] ?? "";
  return line.startsWith("Task: ") ? line.slice("Task: ".length).trim() : "";
}

function phrase(language: unknown): string {
  if (language === "hi") return "सिर में दर्द है।";
  if (language === "hinglish") return "Sir mein dard hai Monday se.";
  return "Headache since Monday.";
}

function textOf(data: Row): string {
  const transcript = row(data.transcript);
  const segments = Array.isArray(transcript?.segments) ? transcript.segments : [];
  return segments
    .map((segment) => (typeof row(segment)?.text === "string" ? String(row(segment)?.text) : ""))
    .join("\n");
}

function said(haystack: string, needle: string): boolean {
  return haystack.toLowerCase().includes(needle.toLowerCase());
}

function stubBody(system: string, user: string): unknown {
  if (user.startsWith("Are any words spoken")) return { speech: true, sample: "Headache since Monday." };
  if (user.startsWith("Derive search terms")) return { terms: ["headache", "example"] };
  if (user.startsWith("Say whether")) {
    return {
      relevant: true,
      summary: "One example abstract mentions this claim.",
      pmids: ["12345678"],
    };
  }
  const task = taskOf(system);
  const data = readData(user);
  const line = phrase(data.language);
  if (task === "liveStt") return { text: line };
  if (task === "fullStt") {
    return {
      segments: [
        { speaker: "patient", text: line },
        {
          speaker: "doctor",
          text: "Take Glycomet 500 with breakfast. Walk ten minutes after lunch. Come back after two weeks.",
        },
      ],
    };
  }
  if (task === "tellTurn" || task === "mindTurn") {
    const turns = Array.isArray(data.turns) ? data.turns : [];
    const last = [...turns].reverse().find((turn) => row(turn)?.role === "user");
    const spoken = typeof row(last)?.text === "string" ? String(row(last)?.text) : line;
    if (system.includes("The interview is over")) {
      if (task === "mindTurn") {
        return {
          safety: { crisis: false },
          outcome: {
            done: true,
            checkIn: {
              summary: `Check-in noted: ${spoken.slice(0, 180)}`,
              themes: ["check-in"],
            },
          },
        };
      }
      return {
        safety: { crisis: false },
        outcome: { done: true, entry: { kind: "symptom", title: spoken.slice(0, 200) } },
      };
    }
    return {
      safety: { crisis: false },
      outcome: {
        done: false,
        question: task === "mindTurn" ? "How have sleep and energy been?" : "What else should your doctor know?",
      },
    };
  }
  if (task === "medicineNormalise") {
    return { candidates: [{ generics: ["example"], confidence: 0.2 }] };
  }
  if (task === "visitPrepare") {
    const ids = Array.isArray(data.itemIds)
      ? data.itemIds.filter((id): id is string => typeof id === "string")
      : [];
    const history = row(data.history);
    const entries = Array.isArray(history?.entries)
      ? history.entries.map(row).filter((e): e is Row => e !== null)
      : [];
    const pastVisits = Array.isArray(history?.pastVisits)
      ? history.pastVisits.map(row).filter((v): v is Row => v !== null)
      : [];
    const medicines = Array.isArray(history?.medicines)
      ? history.medicines.map(row).filter((m): m is Row => m !== null)
      : [];
    let newestVisitMs = Number.NEGATIVE_INFINITY;
    for (const visit of pastVisits) {
      const ms = typeof visit.at === "string" ? Date.parse(visit.at) : Number.NaN;
      if (Number.isFinite(ms) && ms > newestVisitMs) newestVisitMs = ms;
    }
    const isRecent = (at: unknown): boolean => {
      if (typeof at !== "string") return false;
      if (!Number.isFinite(newestVisitMs)) return true;
      const ms = Date.parse(at);
      return Number.isFinite(ms) ? ms > newestVisitMs : false;
    };
    const recent = [
      ...entries.filter((e) => e.kind === "symptom" && isRecent(e.at)),
      ...entries.filter((e) => e.kind === "report" && isRecent(e.at)),
    ];
    const items: Array<{ id: string; kind: string; text: string }> = [];
    let idx = 0;
    for (const fact of recent) {
      const id = ids[idx];
      if (!id) break;
      idx += 1;
      items.push({ id, kind: "since_last_visit", text: String(fact.title ?? "Logged item") });
    }
    for (const med of medicines) {
      const id = ids[idx];
      if (!id) break;
      idx += 1;
      items.push({ id, kind: "current_medicine", text: String(med.name ?? "Medicine") });
    }
    for (; idx < ids.length; idx += 1) {
      items.push({ id: ids[idx]!, kind: "question", text: "Ask your doctor about this." });
    }
    return { items };
  }
  if (task === "visitChecklist") {
    const items = Array.isArray(data.items) ? data.items : [];
    const transcript = textOf(data);
    return {
      mentioned: items.flatMap((item) => {
        const record = row(item);
        const text = typeof record?.text === "string" ? record.text : "";
        return record && typeof record.id === "string" && text && said(transcript, text)
          ? [{ id: record.id, quote: text.slice(0, 500) }]
          : [];
      }),
    };
  }
  if (task === "visitCatch") {
    const transcript = textOf(data);
    const brief = Array.isArray(data.brief) ? data.brief : [];
    const clashes = Array.isArray(data.clashes) ? data.clashes : [];
    const history = row(data.history);
    const medicines = Array.isArray(history?.medicines) ? history.medicines : [];
    return {
      neverMentioned: brief.flatMap((item) => {
        const record = row(item);
        const text = typeof record?.text === "string" ? record.text : "";
        return record && record.kind !== "question" && typeof record.id === "string" && !said(transcript, text)
          ? [{ id: record.id }]
          : [];
      }),
      medicinesNeverMentioned: medicines.flatMap((item) => {
        const record = row(item);
        const name = typeof record?.name === "string" ? record.name : "";
        return record && typeof record.id === "string" && !said(transcript, name) ? [{ id: record.id }] : [];
      }),
      clashes: clashes.flatMap((item) => {
        const record = row(item);
        if (!record || record.status !== "clash_found" || typeof record.id !== "string") return [];
        return [{ id: record.id, explanation: "Ask your doctor about these two medicines." }];
      }),
      questionsUnasked: brief.flatMap((item) => {
        const record = row(item);
        const text = typeof record?.text === "string" ? record.text : "";
        return record && record.kind === "question" && typeof record.id === "string" && !said(transcript, text)
          ? [{ id: record.id }]
          : [];
      }),
      betterAnswers: [],
    };
  }
  if (task === "visitAfter") {
    return {
      heardPrescriptions: [
        {
          name: "Glycomet",
          doseAsSaid: "500",
          timingAsSaid: "with breakfast",
          quote: "Take Glycomet 500 with breakfast.",
        },
      ],
      heardInstructions: [
        { text: "Walk ten minutes after lunch.", quote: "Walk ten minutes after lunch." },
      ],
      followUp: { whenAsSaid: "after two weeks", quote: "Come back after two weeks." },
    };
  }
  if (task === "mindPatterns") {
    const checkIns = Array.isArray(data.checkIns) ? data.checkIns : [];
    const first = row(checkIns[0]);
    if (!first || typeof first.id !== "string") return { observations: [] };
    return { observations: [{ text: "Ask your therapist about this pattern.", checkInIds: [first.id] }] };
  }
  if (task === "therapyPrepare") {
    const ids = Array.isArray(data.itemIds) ? data.itemIds : [];
    const first = ids.find((id): id is string => typeof id === "string");
    return {
      bringUp: first ? [{ id: first, text: "Ask your therapist about this." }] : [],
      sinceLastSession: [],
      tried: [],
    };
  }
  if (task === "sessionCheck") {
    const topics = Array.isArray(data.topics) ? data.topics : [];
    const transcript = row(data.transcript);
    const segments = Array.isArray(transcript?.segments) ? transcript.segments : [];
    const patient = segments
      .filter((segment) => row(segment)?.speaker === "patient")
      .map((segment) => (typeof row(segment)?.text === "string" ? String(row(segment)?.text) : ""))
      .join("\n");
    return {
      topics: topics.flatMap((topic) => {
        const record = row(topic);
        if (!record || typeof record.id !== "string") return [];
        const text = typeof record.text === "string" ? record.text : "";
        return said(patient, text) && text.length > 0
          ? [{ id: record.id, raised: true, quote: text.slice(0, 500) }]
          : [{ id: record.id, raised: false }];
      }),
    };
  }
  if (task === "sessionAfter") {
    const topics = Array.isArray(data.topics) ? data.topics : [];
    return {
      safety: { crisis: false },
      notes: [],
      topicsNotReached: topics.flatMap((topic) => {
        const record = row(topic);
        return record && typeof record.id === "string" ? [{ id: record.id }] : [];
      }),
      therapistSaidToTry: [],
      reflectionPrompt: "Ask your therapist what you want to bring next time.",
    };
  }
  if (task === "safetyScreen") return { crisis: false };
  return {};
}

export async function stubComplete(args: CompleteArgs): Promise<Completion> {
  const task = taskOf(args.system);
  (globalThis as { __mentionedTestStub?: string }).__mentionedTestStub = `${STUB_MARKER}:${task}`;
  return {
    text: JSON.stringify(stubBody(args.system, args.user)),
    inTokens: 11,
    outTokens: 7,
    truncated: false,
  };
}
