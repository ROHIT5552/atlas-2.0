// Keep the visual day aligned with the recorded season and date, including overnight bands.
export function activeTodSlots(slots, day) {
  return slots.filter(
    (slot) =>
      (!slot.months ||
        (day && slot.months.includes(Number(day.slice(5, 7))))) &&
      (!slot.effective_from || (day && slot.effective_from <= day)) &&
      (!slot.effective_until || (day && slot.effective_until >= day)),
  );
}

export function todTone(slot, normalRate) {
  if (!slot) return "unknown";
  const delta =
    slot.adjustment_type === "absolute"
      ? typeof normalRate === "number"
        ? slot.energy_rate - normalRate
        : null
      : slot.rate_delta;
  return typeof delta !== "number"
    ? "rate"
    : delta > 0
      ? "surcharge"
      : delta < 0
        ? "rebate"
        : "neutral";
}

export function todDaySegments(slots, day) {
  const active = activeTodSlots(slots, day);
  const minutes = (time, end) => {
    if (!/^\d{2}:\d{2}$/.test(time || "")) return null;
    const [h, m] = time.split(":").map(Number);
    return (h < 24 && m < 60) || (end && h === 24 && m === 0)
      ? h * 60 + m
      : null;
  };
  const ranges = [];
  for (const [index, slot] of active.entries()) {
    const start = minutes(slot.start_time, false),
      end = minutes(slot.end_time, true);
    if (start === null || end === null || start === end)
      return { active, segments: [], invalid: true };
    if (end > start) ranges.push({ start, end, index });
    else {
      ranges.push({ start, end: 1440, index });
      if (end > 0) ranges.push({ start: 0, end, index });
    }
  }
  const boundaries = [
    ...new Set([0, 1440, ...ranges.flatMap((r) => [r.start, r.end])]),
  ].sort((a, b) => a - b);
  const segments = boundaries.slice(0, -1).map((start, i) => {
    const end = boundaries[i + 1];
    const matches = ranges.filter((r) => r.start <= start && r.end >= end);
    return {
      start,
      end,
      index: matches.length === 1 ? matches[0].index : null,
      conflict: matches.length > 1,
    };
  });
  return { active, segments, invalid: false };
}
