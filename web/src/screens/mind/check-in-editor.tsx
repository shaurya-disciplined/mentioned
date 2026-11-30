import { useState } from "react";
import {
  SHORT_TEXT_MAX_CHARS,
  SUMMARY_MAX_CHARS,
  TEXT_MAX_CHARS,
  THEME_MAX,
  THEME_MAX_CHARS,
} from "@mentioned/core/contract";
import { truncateSafe, type MindCheckInRecord } from "@mentioned/core/store";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { useCrisis } from "../../ui/crisis";
import { TextField } from "../../ui/field";
import { useScreenServices } from "../services";
import { blankToUndefined, dayInputValue, dayLabel } from "../body/format";

export function parseThemesInput(value: string): string[] {
  const seen = new Set<string>();
  const themes: string[] = [];
  for (const part of value.split(",")) {
    const cleaned = truncateSafe(part.trim(), THEME_MAX_CHARS).trim();
    const key = cleaned.toLowerCase();
    if (!cleaned || seen.has(key)) continue;
    seen.add(key);
    themes.push(cleaned);
    if (themes.length >= THEME_MAX) break;
  }
  return themes;
}

function dateOrOriginal(field: string, original: string): string {
  if (!field) return original;
  if (field === dayInputValue(original)) return original;
  return field;
}

export function CheckInFacts({ checkIn }: { checkIn: MindCheckInRecord }) {
  return (
    <dl className="facts">
      <div>
        <dt>Date</dt>
        <dd>{dayLabel(checkIn.at)}</dd>
      </div>
      {checkIn.mood ? (
        <div>
          <dt>Mood</dt>
          <dd>{checkIn.mood}</dd>
        </div>
      ) : null}
      {checkIn.sleep ? (
        <div>
          <dt>Sleep</dt>
          <dd>{checkIn.sleep}</dd>
        </div>
      ) : null}
      {checkIn.energy ? (
        <div>
          <dt>Energy</dt>
          <dd>{checkIn.energy}</dd>
        </div>
      ) : null}
      {checkIn.stress ? (
        <div>
          <dt>Stress</dt>
          <dd>{checkIn.stress}</dd>
        </div>
      ) : null}
      {checkIn.themes.length > 0 ? (
        <div>
          <dt>Themes</dt>
          <dd>{checkIn.themes.join(", ")}</dd>
        </div>
      ) : null}
      {checkIn.whatHappened ? (
        <div>
          <dt>What happened</dt>
          <dd>{checkIn.whatHappened}</dd>
        </div>
      ) : null}
    </dl>
  );
}

export function CheckInEditorCard({
  checkIn,
  showDate = false,
  onSaved,
  onCancel,
}: {
  checkIn: MindCheckInRecord;
  showDate?: boolean;
  onSaved: (updated: MindCheckInRecord) => void;
  onCancel: () => void;
}) {
  const { store, now } = useScreenServices();
  const crisis = useCrisis();
  const [summary, setSummary] = useState(checkIn.summary);
  const [at, setAt] = useState(dayInputValue(checkIn.at));
  const [mood, setMood] = useState(checkIn.mood ?? "");
  const [sleep, setSleep] = useState(checkIn.sleep ?? "");
  const [energy, setEnergy] = useState(checkIn.energy ?? "");
  const [stress, setStress] = useState(checkIn.stress ?? "");
  const [themes, setThemes] = useState(checkIn.themes.join(", "));
  const [whatHappened, setWhatHappened] = useState(checkIn.whatHappened ?? "");
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    const nextSummary = truncateSafe(summary.trim(), SUMMARY_MAX_CHARS).trim();
    if (!nextSummary) {
      setFailure("A summary is needed.");
      return;
    }
    setFailure(null);
    crisis.considerAnswer(
      [nextSummary, mood, sleep, energy, stress, themes, whatHappened].filter(Boolean).join("\n"),
    );
    const nextMood = blankToUndefined(mood);
    const nextSleep = blankToUndefined(sleep);
    const nextEnergy = blankToUndefined(energy);
    const nextStress = blankToUndefined(stress);
    const nextWhat = blankToUndefined(whatHappened);
    const nextRecord: MindCheckInRecord = {
      id: checkIn.id,
      at: showDate ? dateOrOriginal(at, checkIn.at) : checkIn.at,
      summary: nextSummary,
      ...(nextMood ? { mood: truncateSafe(nextMood, SHORT_TEXT_MAX_CHARS) } : {}),
      ...(nextSleep ? { sleep: truncateSafe(nextSleep, SHORT_TEXT_MAX_CHARS) } : {}),
      ...(nextEnergy ? { energy: truncateSafe(nextEnergy, SHORT_TEXT_MAX_CHARS) } : {}),
      ...(nextStress ? { stress: truncateSafe(nextStress, SHORT_TEXT_MAX_CHARS) } : {}),
      themes: parseThemesInput(themes),
      ...(nextWhat ? { whatHappened: truncateSafe(nextWhat, TEXT_MAX_CHARS) } : {}),
      ...(checkIn.conversation ? { conversation: checkIn.conversation } : {}),
      createdAt: checkIn.createdAt,
      updatedAt: now(),
    };
    setSaving(true);
    try {
      const saved = await store.saveMindCheckIn(nextRecord);
      onSaved(saved);
    } catch (err) {
      setFailure(err instanceof Error ? err.message : "That check-in could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <div className="stack">
        <h2>Edit check-in</h2>
        {failure ? <p role="alert">{failure}</p> : null}
        <TextField id={`checkin-summary-${checkIn.id}`} label="Summary" value={summary} onChange={setSummary} multiline />
        {showDate ? (
          <TextField id={`checkin-date-${checkIn.id}`} label="Date" type="date" value={at} onChange={setAt} />
        ) : null}
        <TextField id={`checkin-mood-${checkIn.id}`} label="Mood" value={mood} onChange={setMood} />
        <TextField id={`checkin-sleep-${checkIn.id}`} label="Sleep" value={sleep} onChange={setSleep} />
        <TextField id={`checkin-energy-${checkIn.id}`} label="Energy" value={energy} onChange={setEnergy} />
        <TextField id={`checkin-stress-${checkIn.id}`} label="Stress" value={stress} onChange={setStress} />
        <TextField
          id={`checkin-themes-${checkIn.id}`}
          label="Themes (comma-separated)"
          value={themes}
          onChange={setThemes}
        />
        <TextField
          id={`checkin-happened-${checkIn.id}`}
          label="What happened"
          value={whatHappened}
          onChange={setWhatHappened}
          multiline
        />
        <div className="row">
          <Button className="button-primary" onClick={() => void save()} disabled={saving}>
            Save changes
          </Button>
          <Button onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
        </div>
      </div>
    </Card>
  );
}
