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
  ChevronRight,
  GitBranch,
  LayoutDashboard,
} from "lucide-react";
import { NAV_GROUPS, PAGE_PARENTS, PAGES, pageHref } from "./routes";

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

function WorkspaceLink({
  destination,
  context,
  navigate,
  onSelect,
  children,
  ...attributes
}) {
  const params = new URLSearchParams(location.search);
  if (destination !== "review") params.delete("source_id");
  return (
    <a
      {...attributes}
      href={pageHref(destination, context, params)}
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
        onSelect?.();
        navigate(destination);
      }}
    >
      {children}
    </a>
  );
}

export function Breadcrumbs({ page, context, navigate }) {
  const current = PAGES.find((item) => item.key === page);
  const parent = PAGES.find((item) => item.key === PAGE_PARENTS[page]);
  if (!current || page === "overview") return null;
  const trail = [
    { key: "overview", label: "Overview" },
    ...(parent ? [parent] : []),
    current,
  ];
  return (
    <nav className="atlas-breadcrumbs" aria-label="Breadcrumbs">
      <ol>
        {trail.map((item, index) => (
          <li key={item.key}>
            {index > 0 && <ChevronRight size={13} aria-hidden="true" />}
            {item.key === page ? (
              <span aria-current="page">{item.label}</span>
            ) : (
              <WorkspaceLink
                destination={item.key}
                context={context}
                navigate={navigate}
              >
                {item.label}
              </WorkspaceLink>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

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
  function link(item) {
    const Icon = ICONS[item.key];
    return (
      <WorkspaceLink
        destination={item.key}
        context={context}
        navigate={navigate}
        onSelect={close}
        aria-current={page === item.key ? "page" : undefined}
        data-ancestor={PAGE_PARENTS[page] === item.key ? "" : undefined}
      >
        <Icon size={17} aria-hidden="true" />
        <span>{item.label}</span>
      </WorkspaceLink>
    );
  }
  const links = (mobile = false) => (
    <nav aria-label={mobile ? "Mobile navigation" : "Main navigation"}>
      {NAV_GROUPS.map((group) => {
        const roots = group.pages.filter((item) => !PAGE_PARENTS[item.key]);
        if (!roots.length) return null;
        return (
          <div className="atlas-nav-group" key={group.label}>
            <h2>{group.label}</h2>
            <ul>
              {roots.map((item) => {
                const children = PAGES.filter(
                  (candidate) => PAGE_PARENTS[candidate.key] === item.key,
                );
                return (
                  <li key={item.key}>
                    {link(item)}
                    {children.length > 0 && (
                      <ul className="atlas-nav-children">
                        {children.map((child) => (
                          <li key={child.key}>{link(child)}</li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
  return (
    <>
      <aside className="atlas-sidebar">{links()}</aside>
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
