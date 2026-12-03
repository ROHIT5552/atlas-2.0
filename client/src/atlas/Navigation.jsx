import { useEffect, useRef } from "react";
import {
  BookOpen,
  BadgePercent,
  Clock3,
  Cable,
  ArrowLeftRight,
  Network,
  Scale,
  Files,
  FolderOpen,
  Calculator,
  Compass,
  GitCompareArrows,
  ClipboardCheck,
  Menu,
  X,
  ChevronDown,
  GitBranch,
  LayoutDashboard,
} from "lucide-react";
import { NAV_GROUPS, PAGES, pageHref } from "./routes";

const ICONS = {
  overview: LayoutDashboard,
  "brain-map": GitBranch,
  tariffs: BookOpen,
  incentives: BadgePercent,
  tod: Clock3,
  "open-access": Cable,
  settlement: ArrowLeftRight,
  losses: Network,
  "central-laws": Scale,
  regulations: Files,
  workspace: FolderOpen,
  scenarios: Calculator,
  coverage: Compass,
  changes: GitCompareArrows,
  review: ClipboardCheck,
};

export default function Navigation({ page, context, navigate }) {
  const drawer = useRef(null);
  useEffect(() => {
    const desktop = matchMedia("(min-width: 821px)");
    const closeOnDesktop = (event) => {
      if (event.matches) drawer.current?.close();
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);
  const current = PAGES.find((item) => item.key === page);
  function close() {
    drawer.current?.close();
  }
  const links = (mobile = false) => (
    <nav aria-label={mobile ? "Mobile navigation" : "Main navigation"}>
      {NAV_GROUPS.map((group) => (
        <div className="atlas-nav-group" key={group.label}>
          <h2>{group.label}</h2>
          {group.pages.map((item) => {
            const Icon = ICONS[item.key];
            return (
              <a
                key={item.key}
                href={pageHref(item.key, context, location.search)}
                aria-current={page === item.key ? "page" : undefined}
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
                  close();
                  navigate(item.key);
                }}
              >
                <Icon size={18} aria-hidden="true" />
                <span>{item.label}</span>
              </a>
            );
          })}
        </div>
      ))}
    </nav>
  );
  return (
    <>
      <aside className="atlas-sidebar">
        {links()}
        <div className="atlas-sidebar-note">
          NewRa Atlas <span>Regulatory layer</span>
        </div>
      </aside>
      <div className="atlas-mobile-nav">
        <button
          onClick={() => drawer.current.showModal()}
          aria-haspopup="dialog"
          aria-controls="atlas-navigation-drawer"
        >
          <Menu size={19} aria-hidden="true" />
          <span>Browse Atlas</span>
          <strong>{current.label}</strong>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
      </div>
      <dialog
        id="atlas-navigation-drawer"
        className="atlas-navigation-drawer"
        ref={drawer}
        aria-label="Browse Atlas"
        onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          if (
            event.clientX > bounds.right ||
            event.clientX < bounds.left ||
            event.clientY > bounds.bottom ||
            event.clientY < bounds.top
          )
            close();
        }}
      >
        <div className="atlas-drawer-heading">
          <strong>Browse Atlas</strong>
          <button autoFocus onClick={close} aria-label="Close navigation">
            <X size={20} />
          </button>
        </div>
        {links(true)}
      </dialog>
    </>
  );
}
