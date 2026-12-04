export function revealSection(id) {
  const target = document.getElementById(id);
  if (!target) return;
  if (target.tagName === "DETAILS") target.open = true;
  target.scrollIntoView({ block: "start", behavior: "instant" });
  const focus =
    target.tagName === "DETAILS" ? target.querySelector("summary") : target;
  focus?.focus({ preventScroll: true });
}
