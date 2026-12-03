import { useEffect, useId, useRef, useState } from "react";
import { Search as SearchIcon } from "lucide-react";
import { request } from "../services/atlas";

export default function Search({ onSelect }) {
  const [value, setValue] = useState("");
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [status, setStatus] = useState("");
  const [includeExamples, setIncludeExamples] = useState(false);
  const input = useRef(null),
    list = useRef(null),
    id = useId();
  const expanded = open && value.trim().length >= 2;
  useEffect(() => {
    const shortcut = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
        setOpen(true);
      }
    };
    addEventListener("keydown", shortcut);
    return () => removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => {
    if (value.trim().length < 2) return;
    const abort = new AbortController();
    const timer = setTimeout(
      () =>
        request(
          `/search?q=${encodeURIComponent(value.trim())}&include_examples=${includeExamples}`,
          {
            signal: abort.signal,
          },
        )
          .then((r) => {
            setResults(r.results);
            setStatus(
              r.results.length
                ? `${r.results.length} matching records`
                : "No matches. Try a state, DISCOM or category.",
            );
          })
          .catch((e) => {
            if (e.name !== "AbortError") setStatus(e.message);
          }),
      250,
    );
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [value, includeExamples]);
  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);
  function select(item) {
    setOpen(false);
    setValue("");
    setResults([]);
    setActive(-1);
    onSelect(item);
  }
  return (
    <div
      className="atlas-search"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <SearchIcon size={17} aria-hidden="true" />
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-label="Search states, DISCOMs, tariffs and sources"
        aria-autocomplete="list"
        aria-controls={`${id}-results`}
        aria-expanded={expanded}
        aria-activedescendant={
          expanded && active >= 0 ? `${id}-${active}` : undefined
        }
        value={value}
        placeholder="Search the library"
        autoComplete="off"
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setValue(e.target.value);
          setResults([]);
          setActive(-1);
          setOpen(true);
          setStatus("Searching…");
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setOpen(false);
            setActive(-1);
          } else if (["ArrowDown", "ArrowUp"].includes(e.key)) {
            e.preventDefault();
            setOpen(true);
            if (results.length)
              setActive((n) =>
                n < 0
                  ? e.key === "ArrowDown"
                    ? 0
                    : results.length - 1
                  : (n + (e.key === "ArrowDown" ? 1 : -1) + results.length) %
                    results.length,
              );
          } else if (e.key === "Enter" && expanded && active >= 0) {
            e.preventDefault();
            select(results[active]);
          }
        }}
      />
      <kbd className="atlas-search-shortcut" aria-hidden="true">
        Ctrl K
      </kbd>
      {expanded && (
        <div className="atlas-search-results">
          <label className="atlas-check">
            <input
              type="checkbox"
              checked={includeExamples}
              onChange={(e) => {
                setIncludeExamples(e.target.checked);
                setResults([]);
                setActive(-1);
                setStatus("Searching…");
              }}
            />
            Include generated examples
          </label>
          <p className="atlas-search-status" role="status">
            {status}
          </p>
          <div
            id={`${id}-results`}
            role="listbox"
            aria-label="Library search results"
            ref={list}
          >
            {results.map((item, i) => (
              <button
                type="button"
                role="option"
                id={`${id}-${i}`}
                aria-selected={active === i}
                tabIndex={-1}
                key={`${item.type}-${item.id}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => select(item)}
              >
                <small>
                  {item.type} · {item.status}
                  {item.legal_status === "draft" ? " · Draft" : ""}
                </small>
                <span>{item.title}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
