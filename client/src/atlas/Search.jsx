import { useEffect, useId, useRef, useState } from "react";
import { Search as SearchIcon } from "lucide-react";
import { request } from "../services/atlas";
import { PAGES } from "./routes";

const QUICK_PAGES = ["tariffs", "open-access", "workspace", "overview"];
const PAGE_ALIASES = {
  overview: "home dashboard",
  workspace: "assess eligibility applicability workspace",
  changes: "updates amendments register compare versions",
  coverage: "gaps missing data quality verification",
  "brain-map": "connections diagram knowledge graph",
  tariffs: "rates pricing electricity bills",
  tod: "time of use off peak peak hours schedule",
  incentives: "discounts rebates",
  "open-access": "oa eligibility open access",
  settlement: "banking dispatch settlement",
  losses: "wheeling network transmission distribution",
  "central-laws": "acts cerc laws",
  regulations: "state rules orders records",
  scenarios: "calculator simulations calculations",
  review: "sources evidence sign in",
};

function findPages(term, currentPage) {
  if (!term) {
    return QUICK_PAGES.filter((key) => key !== currentPage)
      .slice(0, 3)
      .map((key) => PAGES.find((page) => page.key === key))
      .filter(Boolean);
  }
  const phrase = term.toLowerCase();
  const words = phrase.split(/\s+/);
  return PAGES.filter((page) => page.key !== currentPage)
    .map((page) => {
      const name = `${page.label} ${page.title}`.toLowerCase();
      const keywords = `${name} ${PAGE_ALIASES[page.key] || ""}`;
      const rank = name.includes(phrase)
        ? 2
        : words.every((word) => keywords.includes(word))
          ? 1
          : 0;
      return { page, rank };
    })
    .filter(({ rank }) => rank > 0)
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 4)
    .map(({ page }) => page);
}

export default function Search({
  onSelect,
  onNavigate,
  onCoverageMap,
  currentPage,
}) {
  const [value, setValue] = useState("");
  const [reply, setReply] = useState(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [includeExamples, setIncludeExamples] = useState(false);
  const input = useRef(null);
  const list = useRef(null);
  const id = useId();
  const term = value.trim();
  const canSearchRecords = term.length >= 2;
  const canShowPages = Boolean(onNavigate) && (canSearchRecords || !term);
  const expanded = open && (canSearchRecords || canShowPages);
  const currentReply =
    reply?.term === term && reply?.includeExamples === includeExamples
      ? reply
      : null;
  const pageResults = canShowPages ? findPages(term, currentPage) : [];
  const mapResult =
    onCoverageMap &&
    /^(india( coverage)? map|state map|coverage map|geography)$/i.test(term)
      ? [
          {
            key: "india-coverage",
            tag: "Atlas shortcut",
            title: "India coverage map",
            select: onCoverageMap,
          },
        ]
      : [];
  const results = [
    ...mapResult,
    ...pageResults.map((page) => ({
      key: `page-${page.key}`,
      tag: "Atlas page",
      title: page.label,
      select: () => onNavigate(page.key),
    })),
    ...(currentReply?.results || []).map((item) => ({
      key: `${item.type}-${item.id}`,
      tag: `${item.type} · ${item.status}${item.legal_status === "draft" ? " · Draft" : ""}`,
      title: item.title,
      select: () => onSelect(item),
    })),
  ];
  const status = currentReply
    ? currentReply.error ||
      (currentReply.results.length
        ? `${currentReply.results.length} matching records`
        : "No matching records. Try a state, DISCOM or category.")
    : "Searching records…";
  useEffect(() => {
    const shortcut = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        input.current?.focus();
        setOpen(true);
      }
    };
    addEventListener("keydown", shortcut);
    return () => removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => {
    if (!canSearchRecords) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      const params = new URLSearchParams({
        q: term,
        include_examples: String(includeExamples),
      });
      request(`/search?${params}`, { signal: abort.signal })
        .then(({ results }) => {
          if (!abort.signal.aborted)
            setReply({ term, includeExamples, results });
        })
        .catch((error) => {
          if (!abort.signal.aborted)
            setReply({
              term,
              includeExamples,
              results: [],
              error: error.message,
            });
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [term, canSearchRecords, includeExamples]);
  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);
  function close() {
    setOpen(false);
    setActive(-1);
  }
  function select(result) {
    close();
    setValue("");
    setReply(null);
    result.select();
  }
  return (
    <div
      className="atlas-search"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          input.current?.focus();
          close();
        }
      }}
    >
      <SearchIcon size={17} aria-hidden="true" />
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-label="Search Atlas pages, states, DISCOMs, tariffs and sources"
        aria-autocomplete="list"
        aria-controls={expanded ? `${id}-results` : undefined}
        aria-expanded={expanded}
        aria-activedescendant={
          expanded && results[active] ? `${id}-${active}` : undefined
        }
        aria-keyshortcuts="Control+k Meta+k"
        value={value}
        placeholder="Search pages and records"
        autoComplete="off"
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(event) => {
          setValue(event.target.value);
          setActive(-1);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            if (!canSearchRecords && term) return;
            event.preventDefault();
            setOpen(true);
            if (!results.length) return;
            const last = results.length - 1;
            setActive((index) =>
              event.key === "ArrowDown"
                ? index < last
                  ? index + 1
                  : 0
                : index > 0
                  ? index - 1
                  : last,
            );
          } else if (event.key === "Enter" && expanded && results.length) {
            const result = results[active] || results[0];
            event.preventDefault();
            select(result);
          }
        }}
      />
      <kbd className="atlas-search-shortcut" aria-hidden="true">
        Ctrl K
      </kbd>
      {expanded && (
        <div className="atlas-search-results">
          {canSearchRecords && (
            <>
              <label className="atlas-check">
                <input
                  type="checkbox"
                  checked={includeExamples}
                  onChange={(event) => {
                    setIncludeExamples(event.target.checked);
                    setReply(null);
                    setActive(-1);
                  }}
                />
                Include generated examples
              </label>
              <p className="atlas-search-status" role="status">
                {status}
              </p>
            </>
          )}
          <div
            id={`${id}-results`}
            role="listbox"
            aria-label="Atlas search results"
            ref={list}
          >
            {results.map((result, index) => (
              <button
                type="button"
                role="option"
                id={`${id}-${index}`}
                aria-selected={active === index}
                tabIndex={-1}
                key={result.key}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => select(result)}
              >
                <small>{result.tag}</small>
                <span>{result.title}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
