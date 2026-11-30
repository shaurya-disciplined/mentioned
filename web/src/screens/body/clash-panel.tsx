import { checkClashes, resolveMedicine, type ResolvedMedicine, type SeverityLevel } from "@mentioned/core/meds";
import type { MedicineRecord, StoredMedicineResolution } from "@mentioned/core/store";

function reasonText(reason: "atc_not_downloaded" | "drug_not_in_ddinter"): string {
  if (reason === "atc_not_downloaded") return "The interaction data we have does not cover this pair.";
  return "One of these medicines is not in the interaction data.";
}

function storedToResolved(phrase: string, resolved: StoredMedicineResolution): ResolvedMedicine {
  return {
    phrase,
    confidence: resolved.confidence,
    ingredients: resolved.ingredients.map((ingredient) => ({
      genericId: ingredient.genericId,
      genericName: ingredient.genericName,
      ...(ingredient.strength ? { strength: ingredient.strength } : {}),
    })),
    ...(resolved.brandId && resolved.brandName
      ? {
          brand: {
            id: resolved.brandId,
            name: resolved.brandName,
            aliases: [],
            ingredients: [],
            sourceUrl: "",
          },
        }
      : {}),
    ...(resolved.genericId && resolved.genericName
      ? {
          generic: {
            id: resolved.genericId,
            name: resolved.genericName,
            synonyms: [],
            devanagari: [],
            atcCode: "",
            atcGroup: "",
            coveredByDDInterDownload: false,
            ddinterId: null,
            ddinterName: null,
          },
        }
      : {}),
    ...(resolved.matchedName ? { matchedName: resolved.matchedName } : {}),
    ...(resolved.familyName ? { familyName: resolved.familyName } : {}),
    ...(resolved.ambiguousFamily ? { ambiguousFamily: true } : {}),
    ...(resolved.unresolvedVariant ? { unresolvedVariant: true } : {}),
    ...(resolved.strengthMismatch ? { strengthMismatch: true } : {}),
  };
}

function clashInput(medicine: MedicineRecord): ResolvedMedicine | string {
  const phrase = medicine.phraseAsSaid;
  const stored = medicine.resolved;
  if (!stored) return phrase;
  if ((stored.confidence === "exact" || stored.confidence === "alias") && stored.ingredients.length > 0) {
    return storedToResolved(phrase, stored);
  }
  const confirmed = stored.brandName ?? stored.genericName ?? stored.matchedName;
  if (confirmed && confirmed.trim().toLowerCase() !== phrase.trim().toLowerCase()) {
    const again = resolveMedicine(confirmed);
    if ((again.confidence === "exact" || again.confidence === "alias") && again.ingredients.length > 0) {
      return { ...again, phrase };
    }
  }
  const byGenerics = genericsAllResolve(phrase, stored);
  if (byGenerics) return byGenerics;
  return { phrase, confidence: "unknown", ingredients: [] };
}

function genericsAllResolve(phrase: string, stored: StoredMedicineResolution): ResolvedMedicine | null {
  if (stored.ingredients.length === 0) return null;
  const ingredients: ResolvedMedicine["ingredients"] = [];
  for (const item of stored.ingredients) {
    const name = item.genericName.trim();
    if (!name) return null;
    const again = resolveMedicine(name);
    if ((again.confidence !== "exact" && again.confidence !== "alias") || again.ingredients.length === 0) return null;
    for (const ingredient of again.ingredients) {
      const strength = item.strength ?? ingredient.strength;
      ingredients.push({
        genericId: ingredient.genericId,
        genericName: ingredient.genericName,
        ...(strength ? { strength } : {}),
      });
    }
  }
  return { phrase, confidence: "alias", ingredients };
}

function prominentSeverity(severity: SeverityLevel): boolean {
  return severity === "Major" || severity === "Moderate";
}

export function ClashPanel({
  medicines,
  enabled,
}: {
  medicines: readonly MedicineRecord[];
  enabled: boolean;
}) {
  if (!enabled) {
    return (
      <p role="status" className="muted">
        Clash check is off, so these medicines were not checked. This is not a verdict.
      </p>
    );
  }

  const active = medicines.filter((medicine) => medicine.stoppedAt === undefined);
  if (active.length < 2) {
    return (
      <p role="status" className="muted">
        Add at least two current medicines before a pair can be checked. An empty check is not a verdict.
      </p>
    );
  }

  const result = checkClashes(active.map(clashInput));
  const prominent = result.clashes.filter((clash) => prominentSeverity(clash.severity));
  const quiet: { key: string; text: string }[] = [];
  const visible: { key: string; text: string }[] = [];
  for (const clash of result.clashes) {
    if (prominentSeverity(clash.severity)) continue;
    quiet.push({
      key: `${clash.genericA}-${clash.genericB}-${clash.medicineA}`,
      text: `${clash.medicineA} and ${clash.medicineB}. Severity: ${clash.severity}. ${clash.advice}`,
    });
  }
  for (const pair of result.checkedNoneListed) {
    quiet.push({ key: `none-${pair.genericA}-${pair.genericB}`, text: pair.advice });
  }
  for (const pair of result.notCovered) {
    quiet.push({
      key: `cover-${pair.genericA}-${pair.genericB}-${pair.reason}`,
      text: `${pair.medicineA} and ${pair.medicineB}. ${reasonText(pair.reason)} ${pair.advice}`,
    });
  }
  for (const medicine of result.unresolvedMedicines) {
    const name = medicine.phrase.trim() || medicine.matchedName || "This medicine";
    visible.push({
      key: `unresolved-${name}`,
      text: `Could not check ${name}. The data does not cover this medicine.`,
    });
  }
  for (const item of result.duplicateIngredients) {
    visible.push({ key: `dup-${item.genericId}`, text: item.advice });
  }
  const hasWarning = prominent.length > 0 || quiet.length > 0 || visible.length > 0;

  return (
    <div className="stack care-clashes">
      {prominent.length > 0 ? (
        <section>
          <h2>Listed clash</h2>
          <ul className="list care-rows">
            {prominent.map((clash) => (
              <li key={`${clash.genericA}-${clash.genericB}-${clash.medicineA}`} className="card clash-card">
                <p className="clash-pair">
                  {clash.medicineA} and {clash.medicineB}
                </p>
                <p className="clash-severity" data-severity={clash.severity}>
                  Severity: {clash.severity}
                </p>
                <p>{clash.advice}</p>
                <p className="clash-source">
                  <a href={clash.sourceUrl} rel="noreferrer">
                    {clash.source}
                  </a>
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {visible.length > 0 ? (
        <ul className="compact">
          {visible.map((line) => (
            <li key={line.key}>{line.text}</li>
          ))}
        </ul>
      ) : null}
      {quiet.length > 0 ? (
        <details className="disclosure">
          <summary>Other results ({quiet.length})</summary>
          <ul className="compact">
            {quiet.map((line) => (
              <li key={line.key}>{line.text}</li>
            ))}
          </ul>
        </details>
      ) : null}
      {hasWarning ? (
        <p className="muted care-credit">
          Interaction listings come from{" "}
          <a href="https://ddinter2.scbdd.com/" rel="noreferrer">
            DDInter 2.0
          </a>{" "}
          under{" "}
          <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" rel="noreferrer">
            CC BY-NC-SA 4.0
          </a>
          .
        </p>
      ) : (
        <p role="status">No pair result came back. This is not a verdict.</p>
      )}
    </div>
  );
}
