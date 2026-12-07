function trimText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeStringArray(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((e) => trimText(e)).filter(Boolean))];
}

function normalizeInt(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

const bad = (message) => Object.assign(new Error(message), { status: 400 });

// Rules that keep a course usable: a paid course must have a price, seats must be a sensible number,
// and free-text fields have limits.
export function normalizeTrainingInput(input) {
  const out = normalizeTrainingFields(input);
  const rawPrice = Number(input?.price);
  if (out.type === "paid") {
    if (!(out.price >= 1)) throw bad("A paid training needs a price of at least 1. Choose Free for a free course.");
    if (out.price > 100000) throw bad("The price cannot be more than 100,000.");
  } else if (input?.price !== undefined && input?.price !== "" && rawPrice < 0) throw bad("The price cannot be negative.");
  if (!(out.capacity >= 1 && out.capacity <= 10000)) throw bad("Capacity must be between 1 and 10,000 seats.");
  if (out.title.length > 200) throw bad("The title is too long (maximum 200 characters).");
  if (out.description.length > 5000) throw bad("The description is too long (maximum 5,000 characters).");
  for (const key of ["duration", "schedule", "location"]) if (out[key].length > 200) throw bad(`The ${key} is too long (maximum 200 characters).`);
  if (out.topics.length > 30 || out.targetAudience.length > 30) throw bad("Too many topics or audience entries (maximum 30).");
  return out;
}

function normalizeTrainingFields(input) {
  const type = input?.type === "paid" ? "paid" : "free";
  return {
    title: trimText(input?.title),
    description: trimText(input?.description),
    type,
    price: type === "paid" ? normalizeInt(input?.price, 0) : 0,
    format: ["online", "in-person", "hybrid"].includes(input?.format) ? input.format : "online",
    duration: trimText(input?.duration),
    schedule: trimText(input?.schedule),
    capacity: normalizeInt(input?.capacity, 50),
    status: ["upcoming", "ongoing", "completed"].includes(input?.status) ? input.status : "upcoming",
    topics: normalizeStringArray(input?.topics),
    location: trimText(input?.location),
    targetAudience: normalizeStringArray(input?.targetAudience),
    level: ["beginner", "intermediate", "advanced"].includes(input?.level) ? input.level : "beginner",
  };
}
