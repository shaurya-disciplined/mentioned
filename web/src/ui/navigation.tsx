import { useEffect, useRef } from "react";
import { NavLink, useLocation } from "react-router";

export type NavItem = {
  to: string;
  label: string;
  /* One plain line under the label on wide screens, so every place says what it is for. */
  hint?: string;
  /* Links that share a group sit together under that group's name. */
  group?: string;
};

function slug(path: string): string {
  return path === "/" ? "home" : path.replace(/\W+/g, "");
}

export function Navigation({ links }: { links: readonly NavItem[] }) {
  const groups: { name: string | undefined; items: NavItem[] }[] = [];
  for (const link of links) {
    const last = groups[groups.length - 1];
    if (last && last.name === link.group) last.items.push(link);
    else groups.push({ name: link.group, items: [link] });
  }
  const listRef = useRef<HTMLUListElement>(null);
  const { pathname } = useLocation();
  /* On phones the strip scrolls sideways: keep the current place in view. */
  useEffect(() => {
    const list = listRef.current;
    const active = list?.querySelector<HTMLElement>(".nav-link.active");
    if (!list || !active || list.scrollWidth <= list.clientWidth) return;
    list.scrollLeft = active.offsetLeft - (list.clientWidth - active.offsetWidth) / 2;
  }, [pathname, links.length]);
  return (
    <nav aria-label="Primary" className="nav">
      <ul className="nav-list" ref={listRef}>
        {groups.map((group, groupIndex) => (
          <li key={`${group.name ?? "top"}-${groupIndex}`} className="nav-group">
            {group.name ? (
              <span className="nav-group-name" aria-hidden="true">
                {group.name}
              </span>
            ) : null}
            <ul className="nav-group-list">
              {group.items.map((link) => {
                const hintId = link.hint ? `nav-hint-${slug(link.to)}` : undefined;
                return (
                  <li key={link.to}>
                    <NavLink
                      to={link.to}
                      end
                      viewTransition
                      aria-describedby={hintId}
                      className={({ isActive }) => (isActive ? "nav-link active" : "nav-link")}
                    >
                      <span className="nav-label">{link.label}</span>
                      {link.hint ? (
                        <span className="nav-hint" id={hintId} aria-hidden="true">
                          {link.hint}
                        </span>
                      ) : null}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
    </nav>
  );
}
