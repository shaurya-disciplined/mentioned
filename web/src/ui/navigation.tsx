import { NavLink } from "react-router";

export type NavItem = {
  to: string;
  label: string;
};

export function Navigation({ links }: { links: readonly NavItem[] }) {
  return (
    <nav aria-label="Primary">
      <ul className="nav-list">
        {links.map((link) => (
          <li key={link.to}>
            <NavLink to={link.to} end className={({ isActive }) => (isActive ? "nav-link active" : "nav-link")}>
              {link.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
