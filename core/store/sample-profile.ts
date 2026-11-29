import { isoSchema } from "../contract";
import { storeError } from "./errors";
import { createMedicineRecord, recomputeMindThemes } from "./helpers";
import type {
  AllergyRecord,
  BodyEntry,
  MindCheckInRecord,
  ReportRecord,
  StoreDataPayload,
  TherapySessionRecord,
  UserSettings,
  VisitBriefRecord,
  VisitQuestionRecord,
  VisitRecord,
} from "./types";

const DAY_MS = 86_400_000;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function isoAt(baseMs: number, dayOffset: number, hourUtc = 9, minuteUtc = 0): string {
  const d = new Date(baseMs + dayOffset * DAY_MS);
  const year = d.getUTCFullYear();
  const month = pad2(d.getUTCMonth() + 1);
  const day = pad2(d.getUTCDate());
  return `${year}-${month}-${day}T${pad2(hourUtc)}:${pad2(minuteUtc)}:00.000Z`;
}

function dateOnlyAt(baseMs: number, dayOffset: number): string {
  const d = new Date(baseMs + dayOffset * DAY_MS);
  const year = d.getUTCFullYear();
  const month = pad2(d.getUTCMonth() + 1);
  const day = pad2(d.getUTCDate());
  return `${year}-${month}-${day}`;
}

export interface SampleProfileBundle {
  settings: UserSettings;
  data: StoreDataPayload;
}

/**
 * Builds a deterministic, fictional six-week Body & Mind diary relative to `now`.
 * All dates are anchored to `now`, so past history stays recent and planned
 * doctor/therapy visits stay in the future.
 */
export function buildSampleProfile(now = new Date().toISOString()): SampleProfileBundle {
  if (!isoSchema.safeParse(now).success) {
    throw storeError("validation_failed", "Invalid timestamp for sample profile.");
  }
  const baseMs = Date.parse(now);
  if (!Number.isFinite(baseMs)) {
    throw storeError("validation_failed", "Invalid timestamp for sample profile.");
  }

  const settings: UserSettings = {
    language: "hinglish",
    clashCheckEnabled: true,
    researchModeEnabled: false,
    voiceEnabled: false,
    updatedAt: now,
  };

  const entries: BodyEntry[] = [
    {
      id: "sample-ent-fatigue",
      at: isoAt(baseMs, -42, 10, 15),
      kind: "symptom",
      title: "Afternoon thakan and heavy eyes after lunch",
      onsetAsSaid: "been happening most afternoons for ~2 weeks",
      severityAsSaid: "moderate — 3 pm video calls feel foggy",
      betterWorseAsSaid: "strong filter coffee or chai helps for 20 minutes then fades",
      notes: "Eating lighter dal-chawal at lunch didn't make much difference.",
      createdAt: isoAt(baseMs, -42, 10, 15),
      updatedAt: isoAt(baseMs, -42, 10, 15),
    },
    {
      id: "sample-ent-acidity",
      at: isoAt(baseMs, -29, 17, 40),
      kind: "symptom",
      title: "Pet mein jalan (burning acidity) after late dinner",
      onsetAsSaid: "started 4 evenings ago after late spicy takeaway",
      severityAsSaid: "mild to moderate sourness in upper chest",
      betterWorseAsSaid: "worse if I lie down within an hour; better after walking around",
      notes: "Local clinic prescribed a 10-day Pan D course.",
      createdAt: isoAt(baseMs, -29, 17, 40),
      updatedAt: isoAt(baseMs, -29, 17, 40),
    },
    {
      id: "sample-ent-tingling",
      at: isoAt(baseMs, -20, 18, 5),
      kind: "symptom",
      title: "Left fingers jhunjhuni (tingling) & 3 am calf cramp",
      onsetAsSaid: "noticed twice this week while typing late, plus two calf cramps at night",
      severityAsSaid: "brief, lasts 3-5 minutes and settles on its own",
      betterWorseAsSaid: "flexing the foot stops the cramp; completely forgot about it once it quieted down",
      notes: "Easy to overlook on good days — want to mention it at the next checkup.",
      createdAt: isoAt(baseMs, -20, 18, 5),
      updatedAt: isoAt(baseMs, -20, 18, 5),
    },
    {
      id: "sample-ent-neck",
      at: isoAt(baseMs, -11, 8, 20),
      kind: "symptom",
      title: "Gardan aur left shoulder stiffness",
      onsetAsSaid: "woke up stiff after a long laptop sprint",
      severityAsSaid: "sharp pull when turning head left",
      betterWorseAsSaid: "hot water bag helps briefly; picked up Combiflam from the chemist for bad evenings",
      createdAt: isoAt(baseMs, -11, 8, 20),
      updatedAt: isoAt(baseMs, -11, 8, 20),
    },
    {
      id: "sample-ent-dizzy",
      at: isoAt(baseMs, -4, 2, 10),
      kind: "symptom",
      title: "Subah uthte hi halka chakkar (brief lightheadedness)",
      onsetAsSaid: "twice this week right on standing up from bed",
      severityAsSaid: "mild spinning feeling for ~15 seconds",
      betterWorseAsSaid: "better if I sit on the edge of the bed for a minute and drink water first",
      createdAt: isoAt(baseMs, -4, 2, 10),
      updatedAt: isoAt(baseMs, -4, 2, 10),
    },
  ];

  // Current + stopped medicines. Telma 40 (telmisartan) + Combiflam (ibuprofen + paracetamol)
  // triggers a real Moderate clash in DDInter 2.0.
  const medicines = [
    createMedicineRecord({
      id: "sample-med-thyronorm",
      phraseAsSaid: "Thyronorm 50mcg",
      doseAsSaid: "1 goli",
      timingAsSaid: "subah khali pet (6:30 am), 30 min before chai",
      startedAt: dateOnlyAt(baseMs, -120),
      origin: "user",
      now: isoAt(baseMs, -42, 4, 0),
    }),
    createMedicineRecord({
      id: "sample-med-telma",
      phraseAsSaid: "Telma 40",
      doseAsSaid: "1 tablet",
      timingAsSaid: "subah nashte ke baad",
      startedAt: dateOnlyAt(baseMs, -75),
      origin: "user",
      now: isoAt(baseMs, -42, 4, 5),
    }),
    createMedicineRecord({
      id: "sample-med-combiflam",
      phraseAsSaid: "Combiflam",
      doseAsSaid: "1 tablet when needed",
      timingAsSaid: "raat ko after dinner on bad neck-ache days",
      startedAt: dateOnlyAt(baseMs, -10),
      notes: "Bought over the counter from neighbourhood chemist for neck stiffness.",
      origin: "user",
      now: isoAt(baseMs, -10, 16, 0),
    }),
    createMedicineRecord({
      id: "sample-med-pand",
      phraseAsSaid: "Pan D",
      doseAsSaid: "1 capsule",
      timingAsSaid: "subah khali pet before breakfast for 10 days",
      startedAt: dateOnlyAt(baseMs, -29),
      stoppedAt: dateOnlyAt(baseMs, -19),
      notes: "Finished the 10-day course after acidity settled.",
      origin: "user",
      now: isoAt(baseMs, -29, 17, 50),
    }),
    createMedicineRecord({
      id: "sample-med-azithral",
      phraseAsSaid: "Azithral 500mg",
      doseAsSaid: "1 tablet",
      timingAsSaid: "once daily after dinner for 5 days",
      startedAt: dateOnlyAt(baseMs, -36),
      stoppedAt: dateOnlyAt(baseMs, -31),
      notes: "Completed 5-day course for sore throat.",
      origin: "user",
      now: isoAt(baseMs, -36, 15, 0),
    }),
  ];

  const allergies: AllergyRecord[] = [
    {
      id: "sample-alg-amoxicillin",
      at: dateOnlyAt(baseMs, -730),
      substance: "Amoxicillin",
      reactionAsSaid: "Itchy red hives on both forearms and neck ~4 hours after first tablet",
      notes: "Always mention before any antibiotic prescription.",
      createdAt: isoAt(baseMs, -42, 4, 10),
      updatedAt: isoAt(baseMs, -42, 4, 10),
    },
  ];

  const reports: ReportRecord[] = [
    {
      id: "sample-rep-blood",
      at: dateOnlyAt(baseMs, -18),
      title: "Routine blood panel (Thyroid, Lipids, HbA1c, Vitamin D)",
      sourceAsSaid: "Neighbourhood lab",
      notes:
        "TSH 4.8 mIU/L (lab ref 0.4-4.2), HbA1c 5.5%, Fasting glucose 96 mg/dL, LDL 118 mg/dL, Vitamin D 19 ng/mL.",
      createdAt: isoAt(baseMs, -18, 7, 30),
      updatedAt: isoAt(baseMs, -18, 7, 30),
    },
  ];

  const pastVisitId = "sample-vis-past";
  const upcomingVisitId = "sample-vis-upcoming";

  const visits: VisitRecord[] = [
    {
      id: pastVisitId,
      status: "completed",
      at: isoAt(baseMs, -41, 5, 30),
      scheduledAt: isoAt(baseMs, -41, 5, 30),
      title: "Family physician checkup — BP & tiredness",
      doctorOrClinicAsSaid: "Family physician",
      consentGiven: true,
      consentAt: isoAt(baseMs, -41, 5, 29),
      transcriptSegments: [
        {
          speaker: "doctor",
          text: "BP aaj 138 by 88 hai. Telma 40 aur Thyronorm 50mcg time pe chal rahi hai?",
          startMs: 1200,
          endMs: 6500,
        },
        {
          speaker: "patient",
          text: "Haan ji, subah le rahi hoon, bas dopahar ko kaafi neend aur thakan lagti hai.",
          startMs: 7000,
          endMs: 12400,
        },
        {
          speaker: "doctor",
          text: "Theek hai, ek baar TSH, lipid profile, sugar aur Vitamin D check kara lo, phir review karenge.",
          startMs: 13000,
          endMs: 19200,
        },
      ],
      afterNotes:
        "BP measured 138/88. Asked to continue Telma 40 and Thyronorm 50mcg consistently, get thyroid/sugar/lipid/Vitamin D blood tests done, and cut back on namkeen and late dinners.",
      afterExtracted: {
        heardPrescriptions: [],
        heardInstructions: [
          {
            text: "Get TSH, lipid profile, blood sugar, and Vitamin D blood tests before follow-up",
            quote: "ek baar TSH, lipid profile, sugar aur Vitamin D check kara lo, phir review karenge",
          },
        ],
        followUp: {
          whenAsSaid: "after lab reports come back",
          quote: "phir review karenge",
        },
      },
      createdAt: isoAt(baseMs, -41, 5, 30),
      updatedAt: isoAt(baseMs, -41, 6, 15),
    },
    {
      id: upcomingVisitId,
      status: "planned",
      at: isoAt(baseMs, 3, 5, 30),
      scheduledAt: isoAt(baseMs, 3, 5, 30),
      title: "Physician follow-up — lab review & BP check",
      doctorOrClinicAsSaid: "Family physician",
      consentGiven: false,
      transcriptSegments: [],
      createdAt: isoAt(baseMs, -5, 11, 0),
      updatedAt: isoAt(baseMs, -5, 11, 0),
    },
  ];

  const visitQuestions: VisitQuestionRecord[] = [
    {
      id: "sample-q-tsh",
      visitId: upcomingVisitId,
      at: isoAt(baseMs, -17, 14, 0),
      text: "My TSH was 4.8 on the recent test — should I ask about Thyronorm timing or dose?",
      status: "open",
      source: "user",
      createdAt: isoAt(baseMs, -17, 14, 0),
      updatedAt: isoAt(baseMs, -17, 14, 0),
    },
    {
      id: "sample-q-combiflam",
      visitId: upcomingVisitId,
      at: isoAt(baseMs, -9, 16, 30),
      text: "I took Combiflam for neck stiffness while on Telma 40 — what safer option should I use?",
      status: "open",
      source: "user",
      createdAt: isoAt(baseMs, -9, 16, 30),
      updatedAt: isoAt(baseMs, -9, 16, 30),
    },
    {
      id: "sample-q-vitd",
      visitId: upcomingVisitId,
      at: isoAt(baseMs, -4, 4, 0),
      text: "My Vitamin D was 19 ng/mL — do I need a supplement?",
      status: "open",
      source: "user",
      createdAt: isoAt(baseMs, -4, 4, 0),
      updatedAt: isoAt(baseMs, -4, 4, 0),
    },
    {
      id: "sample-q-chakkar",
      visitId: upcomingVisitId,
      at: isoAt(baseMs, -3, 18, 0),
      text: "Could my morning chakkar be related to my BP or Telma 40?",
      status: "open",
      source: "user",
      createdAt: isoAt(baseMs, -3, 18, 0),
      updatedAt: isoAt(baseMs, -3, 18, 0),
    },
  ];

  const visitBriefs: VisitBriefRecord[] = [
    {
      id: "sample-brief-upcoming",
      visitId: upcomingVisitId,
      at: isoAt(baseMs, -1, 13, 0),
      language: "hinglish",
      items: [
        {
          id: "sample-bi-1",
          kind: "say_first",
          text: "Brief tingling in left fingers (~3 weeks ago).",
        },
        {
          id: "sample-bi-1b",
          kind: "say_first",
          text: "Night calf cramps (~3 weeks ago).",
        },
        {
          id: "sample-bi-1c",
          kind: "say_first",
          text: "Morning chakkar (lightheadedness) twice this week.",
        },
        {
          id: "sample-bi-2",
          kind: "since_last_visit",
          text: "Recent lab: TSH 4.8 mIU/L (ref 0.4-4.2).",
        },
        {
          id: "sample-bi-2b",
          kind: "since_last_visit",
          text: "Recent lab: Vitamin D 19 ng/mL.",
        },
        {
          id: "sample-bi-2c",
          kind: "since_last_visit",
          text: "Recent lab: LDL 118 mg/dL.",
        },
        {
          id: "sample-bi-2d",
          kind: "since_last_visit",
          text: "Recent labs: HbA1c 5.5% and fasting glucose 96 mg/dL.",
        },
        {
          id: "sample-bi-3",
          kind: "current_medicine",
          text: "Thyronorm 50mcg (subah khali pet).",
        },
        {
          id: "sample-bi-3b",
          kind: "current_medicine",
          text: "Telma 40 (after breakfast).",
        },
        {
          id: "sample-bi-3c",
          kind: "current_medicine",
          text: "Combiflam (occasional at night for neck stiffness).",
        },
        {
          id: "sample-bi-4",
          kind: "question",
          text: "I took Combiflam for neck stiffness while on Telma 40 — what safer option should I use?",
        },
        {
          id: "sample-bi-4b",
          kind: "question",
          text: "My TSH was 4.8 on the recent test — should I ask about Thyronorm timing or dose?",
        },
        {
          id: "sample-bi-4c",
          kind: "question",
          text: "My Vitamin D was 19 ng/mL — do I need a supplement?",
        },
        {
          id: "sample-bi-4d",
          kind: "question",
          text: "Could my morning chakkar be related to my BP or Telma 40?",
        },
      ],
      mentionedItems: [],
      createdAt: isoAt(baseMs, -1, 13, 0),
      updatedAt: isoAt(baseMs, -1, 13, 0),
    },
  ];

  // ~6 weeks of irregular, realistic Mind check-ins (16 entries: ~2-3/week)
  // showing a visible shift in sleep & work stress after boundary changes.
  const mindCheckIns: MindCheckInRecord[] = [
    {
      id: "sample-chk-01",
      at: isoAt(baseMs, -40, 17, 10),
      mood: "wired and drained",
      sleep: "5.5 hrs, woke up twice",
      energy: "low after 4 pm",
      stress: "high",
      themes: ["work stress", "sleep"],
      whatHappened: "Client release slipped so stayed on laptop past 11 pm fixing copy.",
      summary: "Late release work pushed sleep to 5.5 hours and left eyes burning all afternoon.",
      createdAt: isoAt(baseMs, -40, 17, 10),
      updatedAt: isoAt(baseMs, -40, 17, 10),
    },
    {
      id: "sample-chk-02",
      at: isoAt(baseMs, -38, 16, 45),
      mood: "irritable",
      sleep: "5 hrs",
      stress: "high",
      themes: ["work stress", "overthinking"],
      whatHappened: "Snapped at a junior teammate on call over a minor formatting error, felt awful after.",
      summary: "Short fuse on morning standup after another five-hour night.",
      createdAt: isoAt(baseMs, -38, 16, 45),
      updatedAt: isoAt(baseMs, -38, 16, 45),
    },
    {
      id: "sample-chk-03",
      at: isoAt(baseMs, -35, 6, 20),
      mood: "flat",
      sleep: "6.5 hrs",
      energy: "okay",
      stress: "medium",
      themes: ["family expectations", "overthinking"],
      whatHappened: "Afternoon call from home turned into the usual questions about switching teams and wedding plans.",
      summary: "Family phone call left a lingering heaviness even though sleep was slightly better.",
      createdAt: isoAt(baseMs, -35, 6, 20),
      updatedAt: isoAt(baseMs, -35, 6, 20),
    },
    {
      id: "sample-chk-04",
      at: isoAt(baseMs, -33, 17, 50),
      mood: "restless",
      sleep: "5 hrs, 3 am wakeup",
      stress: "high",
      themes: ["sleep", "work stress"],
      whatHappened: "नींद 3 बजे टूट गई और फिर सुबह तक बस sprint board दिमाग में घूमता रहा।",
      summary: "Woke at 3 am replaying sprint tasks and could not fall back asleep.",
      createdAt: isoAt(baseMs, -33, 17, 50),
      updatedAt: isoAt(baseMs, -33, 17, 50),
    },
    {
      id: "sample-chk-05",
      at: isoAt(baseMs, -30, 15, 30),
      mood: "relieved a bit",
      sleep: "6 hrs",
      stress: "medium-high",
      themes: ["boundaries", "sleep"],
      whatHappened: "Therapy session today helped me notice I check Slack in bed without even deciding to.",
      summary: "Agreed in therapy to try keeping the phone outside the bedroom after 10 pm.",
      createdAt: isoAt(baseMs, -30, 15, 30),
      updatedAt: isoAt(baseMs, -30, 15, 30),
    },
    {
      id: "sample-chk-06",
      at: isoAt(baseMs, -27, 17, 5),
      mood: "tired",
      sleep: "6 hrs",
      energy: "low",
      stress: "high",
      themes: ["work stress", "boundaries"],
      whatHappened: "Phone stayed in the hall two nights, then manager pinged at 10:15 pm for deck numbers.",
      summary: "Phone boundary held twice before a late manager request pulled me back online.",
      createdAt: isoAt(baseMs, -27, 17, 5),
      updatedAt: isoAt(baseMs, -27, 17, 5),
    },
    {
      id: "sample-chk-07",
      at: isoAt(baseMs, -25, 16, 40),
      mood: "anxious",
      sleep: "5 hrs",
      stress: "high",
      themes: ["sleep", "work stress", "overthinking"],
      whatHappened: "Skipped dinner walk three days straight; chest felt tight before quarterly review.",
      summary: "Skipped walks and slept five hours ahead of quarterly review.",
      createdAt: isoAt(baseMs, -25, 16, 40),
      updatedAt: isoAt(baseMs, -25, 16, 40),
    },
    {
      id: "sample-chk-08",
      at: isoAt(baseMs, -22, 13, 15),
      mood: "mixed",
      sleep: "6.5 hrs",
      energy: "steady",
      stress: "medium",
      themes: ["family expectations", "boundaries"],
      whatHappened: "Told Maa clearly I will visit next month instead of trying to squeeze a quick trip mid-sprint.",
      summary: "Set a clear travel date with Maa; felt guilty for 20 minutes then actually calmer.",
      createdAt: isoAt(baseMs, -22, 13, 15),
      updatedAt: isoAt(baseMs, -22, 13, 15),
    },
    {
      id: "sample-chk-09",
      at: isoAt(baseMs, -19, 17, 25),
      mood: "exhausted",
      sleep: "5.5 hrs",
      stress: "high",
      themes: ["work stress", "sleep"],
      whatHappened: "Said yes to covering a teammate's handoff on top of my own backlog.",
      summary: "Took on extra handoff out of habit and ended up working past midnight.",
      createdAt: isoAt(baseMs, -19, 17, 25),
      updatedAt: isoAt(baseMs, -19, 17, 25),
    },
    {
      id: "sample-chk-10",
      at: isoAt(baseMs, -14, 16, 0),
      mood: "hopeful",
      sleep: "6 hrs",
      stress: "medium",
      themes: ["boundaries", "work stress"],
      whatHappened: "Prepped the trade-off pushback note we practised in yesterday's therapy session before sprint planning.",
      summary: "Practised saying 'I can do A by Wednesday or B by Friday, not both' ahead of sprint planning.",
      createdAt: isoAt(baseMs, -14, 16, 0),
      updatedAt: isoAt(baseMs, -14, 16, 0),
    },
    {
      id: "sample-chk-11",
      at: isoAt(baseMs, -12, 15, 45),
      mood: "surprised and lighter",
      sleep: "6.5 hrs",
      energy: "better",
      stress: "medium",
      themes: ["boundaries", "work stress"],
      whatHappened: "Used the exact script in morning standup. Nobody got upset — PM just moved the second task to next cycle.",
      summary: "Pushing back in sprint standup went smoothly and cut evening workload.",
      createdAt: isoAt(baseMs, -12, 15, 45),
      updatedAt: isoAt(baseMs, -12, 15, 45),
    },
    {
      id: "sample-chk-12",
      at: isoAt(baseMs, -10, 16, 20),
      mood: "calm despite stiff neck",
      sleep: "7 hrs",
      energy: "okay",
      stress: "low-medium",
      themes: ["sleep", "movement"],
      whatHappened: "Shut laptop at 9:30 pm and walked 20 minutes around the park before dinner.",
      summary: "First solid 7-hour sleep in weeks after a 9:30 pm logoff and short park walk.",
      createdAt: isoAt(baseMs, -10, 16, 20),
      updatedAt: isoAt(baseMs, -10, 16, 20),
    },
    {
      id: "sample-chk-13",
      at: isoAt(baseMs, -8, 16, 55),
      mood: "steady",
      sleep: "7 hrs",
      energy: "good",
      stress: "low-medium",
      themes: ["sleep", "movement", "boundaries"],
      whatHappened: "Aaj shaam phir 20 min walk kiya, khana bhi 8:30 baje ho gaya.",
      summary: "Kept evening walk and early dinner routine; fell asleep easily without scrolling.",
      createdAt: isoAt(baseMs, -8, 16, 55),
      updatedAt: isoAt(baseMs, -8, 16, 55),
    },
    {
      id: "sample-chk-14",
      at: isoAt(baseMs, -5, 14, 10),
      mood: "slightly tense",
      sleep: "6 hrs",
      stress: "medium",
      themes: ["overthinking", "sleep"],
      whatHappened: "Took longer to fall asleep last night thinking about the upcoming product demo.",
      summary: "Pre-demo worry crept back in for an hour before sleep.",
      createdAt: isoAt(baseMs, -5, 14, 10),
      updatedAt: isoAt(baseMs, -5, 14, 10),
    },
    {
      id: "sample-chk-15",
      at: isoAt(baseMs, -3, 16, 30),
      mood: "grounded",
      sleep: "7 hrs",
      energy: "good",
      stress: "low",
      themes: ["sleep", "boundaries", "movement"],
      whatHappened: "Walked before dinner again, muted work notifications after 9 pm.",
      summary: "Slept 7 hours straight through; morning energy felt noticeably steadier.",
      createdAt: isoAt(baseMs, -3, 16, 30),
      updatedAt: isoAt(baseMs, -3, 16, 30),
    },
    {
      id: "sample-chk-16",
      at: isoAt(baseMs, -1, 16, 15),
      mood: "calm",
      sleep: "7.2 hrs",
      energy: "good",
      stress: "low",
      themes: ["sleep", "boundaries"],
      whatHappened: "Finished work by 7:45 pm, made khichdi, talked to cousin without rushing.",
      summary: "Quiet evening and solid 7+ hours of sleep; work stress feels much more manageable than a month ago.",
      createdAt: isoAt(baseMs, -1, 16, 15),
      updatedAt: isoAt(baseMs, -1, 16, 15),
    },
  ];

  const mindThemes = recomputeMindThemes(mindCheckIns, []).map((theme) => ({
    ...theme,
    id: `sample-thm-${theme.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
  }));

  const therapySessions: TherapySessionRecord[] = [
    {
      id: "sample-th-1",
      status: "completed",
      at: isoAt(baseMs, -30, 12, 0),
      scheduledAt: isoAt(baseMs, -30, 12, 0),
      title: "Therapy session — 3 am wakeups & late Slack",
      consentGiven: true,
      consentAt: isoAt(baseMs, -30, 11, 59),
      plannedTopics: [
        { id: "sample-tp-1a", text: "Waking up at 3 am thinking about sprint deadlines" },
        { id: "sample-tp-1b", text: "Checking work messages in bed" },
        { id: "sample-tp-1c", text: "Family call guilt" },
      ],
      transcriptSegments: [],
      notes: [
        {
          text: "Noticed that keeping the phone next to the pillow turns any brief wakeup into work checking.",
          quote: "phone stays right beside my pillow",
        },
      ],
      suggestedToTry: [
        {
          id: "sample-try-1",
          text: "Leave phone charging in the living room after 10 pm for five nights",
          tried: true,
        },
      ],
      topicsNotReached: [{ id: "sample-tp-1c" }],
      reflectionPrompt: "What happens in the first 10 minutes after you close your laptop?",
      createdAt: isoAt(baseMs, -30, 12, 0),
      updatedAt: isoAt(baseMs, -30, 13, 0),
    },
    {
      id: "sample-th-2",
      status: "completed",
      at: isoAt(baseMs, -15, 12, 0),
      scheduledAt: isoAt(baseMs, -15, 12, 0),
      title: "Therapy session — guilt around saying no",
      consentGiven: true,
      consentAt: isoAt(baseMs, -15, 11, 59),
      plannedTopics: [
        { id: "sample-tp-2a", text: "Saying yes to extra handoffs automatically" },
        { id: "sample-tp-2b", text: "Handling family questions without getting defensive" },
      ],
      transcriptSegments: [],
      notes: [
        {
          text: "Practised offering a concrete trade-off instead of a flat yes or guilty refusal.",
          quote: "I can finish A by Wednesday or B by Friday",
        },
      ],
      suggestedToTry: [
        {
          id: "sample-try-2a",
          text: "Use one clear trade-off sentence in sprint planning",
          tried: true,
        },
        {
          id: "sample-try-2b",
          text: "Take a 15-20 minute walk before dinner as a hard workday boundary",
          tried: true,
        },
      ],
      topicsNotReached: [{ id: "sample-tp-2b" }],
      reflectionPrompt: "Notice your shoulders and breathing the next time you pause before saying yes.",
      createdAt: isoAt(baseMs, -15, 12, 0),
      updatedAt: isoAt(baseMs, -15, 13, 0),
    },
    {
      id: "sample-th-next",
      status: "planned",
      at: isoAt(baseMs, 5, 12, 0),
      scheduledAt: isoAt(baseMs, 5, 12, 0),
      title: "Next therapy session — keeping boundaries steady",
      consentGiven: false,
      plannedTopics: [
        { id: "sample-tp-3a", text: "How the 9:30 pm cutoff and evening walk improved sleep" },
        { id: "sample-tp-3b", text: "Pre-demo worry before big workdays that still sneaks in" },
        { id: "sample-tp-3c", text: "Setting expectations gently on family calls" },
      ],
      transcriptSegments: [],
      notes: [],
      suggestedToTry: [],
      topicsNotReached: [],
      createdAt: isoAt(baseMs, -2, 10, 0),
      updatedAt: isoAt(baseMs, -2, 10, 0),
    },
  ];

  return {
    settings,
    data: {
      entries,
      medicines,
      allergies,
      reports,
      visits,
      visitBriefs,
      visitQuestions,
      catchReports: [],
      mindCheckIns,
      mindThemes,
      therapySessions,
    },
  };
}
