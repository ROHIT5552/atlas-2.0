import {
  ArrowLeftRight,
  BadgePercent,
  BookOpen,
  Cable,
  Clock3,
  Files,
  Network,
  Scale,
} from "lucide-react";
import { pageHref } from "./routes";

const TAB_ICONS = {
  tariffs: [BookOpen, "gold"],
  tod: [Clock3, "blue"],
  incentives: [BadgePercent, "green"],
  "open-access": [Cable, "aqua"],
  settlement: [ArrowLeftRight, "blue"],
  losses: [Network, "lavender"],
  regulations: [Files, "blue"],
  "central-laws": [Scale, "lavender"],
};

export default function LibraryTabs({ group, page, context, navigate }) {
  const tabs = group.tabs;
  function moveFocus(event, index) {
    const next = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      event.currentTarget.parentElement.children[next].focus();
    }
  }

  return (
    <div className="atlas-library-tabs" role="tablist" aria-label={group.title}>
      {tabs.map((tab, index) => {
        const [Icon, tone] = TAB_ICONS[tab.key];
        return (
          <a
            key={tab.key}
            id={`atlas-tab-${tab.key}`}
            href={pageHref(tab.key, context, location.search)}
            role="tab"
            aria-selected={tab.key === page}
            aria-controls="atlas-library-panel"
            tabIndex={tab.key === page ? 0 : -1}
            onKeyDown={(event) => {
              if (event.key === " ") {
                event.preventDefault();
                if (tab.key !== page) navigate(tab.key);
              } else moveFocus(event, index);
            }}
            onClick={(event) => {
              if (
                event.button !== 0 ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
              )
                return;
              event.preventDefault();
              if (tab.key !== page) navigate(tab.key);
            }}
          >
            <Icon
              size={15}
              className="atlas-tone-icon"
              data-tone={tone}
              aria-hidden="true"
            />
            {tab.label}
          </a>
        );
      })}
    </div>
  );
}
