export const CIF_DRAFT_KEY = "davari:cif:draft:v1";

// The v1 storage schema contains only the approved CIF fields. File contents,
// passwords, and payment details must stay outside this storage schema.
export const initialCifData = {
  companyName: "",
  contactName: "",
  preferredContact: "Email",
  email: "",
  phone: "",
  fixtureManufacturer: "",
  fixtureType: "",
  fixtureModel: "",
  fixtureInputVoltage: "",
  ipRating: "",
  controlType: "",
  controlModel: "",
  mountingType: "",
  driverManufacturer: "",
  driverOutputType: "",
  driverModel: "",
  driverOutput: "",
  driverInputVoltage: "",
  outputsPerDriver: "",
  dimmingMethod: "",
  ledForwardVoltage: "",
  currentLimiting: "",
  applicationConditions: [],
  dailyHours: "",
  geographicLocation: "",
  issueTypes: [],
  issueOther: "",
  dateFirstObserved: "",
  failureRate: "",
  repeatable: "",
  detailedDescription: "",
  electricalInputVoltage: "",
  groundingCondition: "",
  lineFrequency: "",
  recentElectricalEvents: [],
  surgeProtection: "",
  labTesting: "",
  labResults: "",
  replacementInstalled: "",
  replacementResults: "",
  requestedServices: [],
  expectedTurnaround: "",
  priority: "",
  additionalNotes: "",
};

const fields = Object.entries(initialCifData);
const selectAnswers = (answers) => Object.fromEntries(
  fields.map(([name]) => [name, answers[name]]),
);

function isValidDraft(draft) {
  return draft?.version === 1 &&
    Number.isInteger(draft.page) && draft.page >= 0 && draft.page < 3 &&
    Number.isFinite(draft.scrollTop) && draft.scrollTop >= 0 &&
    typeof draft.savedAt === "string" && Number.isFinite(Date.parse(draft.savedAt)) &&
    draft.answers && fields.every(([name, defaultValue]) => {
      const value = draft.answers[name];
      return Array.isArray(defaultValue)
        ? Array.isArray(value) && value.every((answer) => typeof answer === "string")
        : typeof value === "string";
    });
}

export function readCifDraft() {
  let raw;
  try {
    raw = window.localStorage.getItem(CIF_DRAFT_KEY);
  } catch {
    return { kind: "unavailable" };
  }
  if (raw === null) return { kind: "empty", raw };

  try {
    const draft = JSON.parse(raw);
    if (isValidDraft(draft)) {
      return { kind: "ready", raw, draft: { ...draft, answers: selectAnswers(draft.answers) } };
    }
  } catch {
    // Keep the original value until the customer explicitly replaces it.
  }
  return { kind: "invalid", raw };
}

function currentStorage(expectedRaw) {
  const storage = window.localStorage;
  if (storage.getItem(CIF_DRAFT_KEY) !== expectedRaw) {
    throw new Error("The saved CIF draft changed in another tab.");
  }
  return storage;
}

export function writeCifDraft(expectedRaw, answers, page, scrollTop) {
  const storage = currentStorage(expectedRaw);
  const draft = { version: 1, savedAt: new Date().toISOString(), page, scrollTop, answers: selectAnswers(answers) };
  const raw = JSON.stringify(draft);
  storage.setItem(CIF_DRAFT_KEY, raw);
  return { kind: "ready", raw, draft };
}

export function removeCifDraft(expectedRaw) {
  const storage = currentStorage(expectedRaw);
  storage.removeItem(CIF_DRAFT_KEY);
  return { kind: "empty", raw: null };
}
