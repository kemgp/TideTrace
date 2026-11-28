import { ProfileAvatar } from "./ProfilePhoto.jsx";
import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext.jsx";
import AdminIcon from "./AdminIcon.jsx";
import NotificationMenu from "./NotificationMenu.jsx";
import { readRoleHint, writeRoleHint } from "../api/roleHint.js";
import { energyEnabled } from "../api/energy.js";
import EnergyPill from "./EnergyPill.jsx";

const WAVE = (
  <svg width={24} height={24} viewBox="0 0 24 24" fill="none" strokeWidth="1.8">
    <path d="M2 12c2-3 4-3 6 0s4 3 6 0 4-3 6 0" />
    <path d="M2 17c2-3 4-3 6 0s4 3 6 0 4-3 6 0" />
  </svg>
);

const userLinks = [
  { to: "/user/dashboard", label: "Dashboard", icon: "dashboard" },
  { to: "/user/traces", label: "Traces", icon: "pin" },
  { to: "/user/tides", label: "Tides", icon: "book" },
  { to: "/user/contributions", label: "Contributions", icon: "log" },
];

// Shown only while Tide Energy is switched on.
const energyLink = { to: "/user/energy", label: "Energy", icon: "bolt" };

// Reports (Traces and comments) and My decisions are reached from inside Review.
const modLinks = [
  { to: "/moderator/dashboard", label: "Dashboard", icon: "dashboard" },
  { to: "/moderator/review", label: "Review", icon: "review" },
  { to: "/moderator/analytics", label: "Analytics", icon: "chart" },
];

// Five tabs. Review also holds the Reports view, People holds Users and Moderators, and
// Insights holds Analytics and History (each pair is a segmented control on the page). Platform settings is in the account menu.
const adminLinks = [
  { to: "/admin/dashboard", label: "Dashboard", icon: "dashboard" },
  { to: "/admin/review", label: "Review", icon: "review" },
  { to: "/admin/users", label: "People", icon: "users" },
  { to: "/admin/tides", label: "Content", icon: "book" },
  { to: "/admin/analytics", label: "Insights", icon: "chart" },
];

function hintedLinks() {
  const role = readRoleHint();
  return role === "admin" ? adminLinks : role === "mod" ? modLinks : userLinks;
}

export default function Navbar() {
  const { role, profile, logout, sessionReady } = useApp();

  const location = useLocation();
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);

  const navRef = useRef(null);
  const menuRef = useRef(null);
  const accountRef = useRef(null);
  const accountToggleRef = useRef(null);

  useEffect(() => {
    setOpen(false);
    setAccountOpen(false);
  }, [location.pathname, location.hash, role]);

  useEffect(() => {
    if (role) writeRoleHint(role);
  }, [role]);

  useEffect(() => {
    if (!accountOpen) return;

    const dismiss = (event) => {
      if (event.key === "Escape") {
        setAccountOpen(false);
        accountToggleRef.current?.focus();
      }
    };

    const outside = (event) => {
      if (!accountRef.current?.contains(event.target)) {
        setAccountOpen(false);
      }
    };

    document.addEventListener("keydown", dismiss);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);

    return () => {
      document.removeEventListener("keydown", dismiss);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [accountOpen]);

  useEffect(() => {
    if (!open) return;

    const dismiss = (event) => {
      if (event.key === "Escape") {
        setOpen(false);
        menuRef.current?.focus();
      }
    };

    const outside = (event) => {
      if (!navRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };

    document.addEventListener("keydown", dismiss);
    document.addEventListener("pointerdown", outside);

    return () => {
      document.removeEventListener("keydown", dismiss);
      document.removeEventListener("pointerdown", outside);
    };
  }, [open]);

  useEffect(() => {
    if (!window.matchMedia) return;

    const desktop = window.matchMedia("(min-width:1280px)");

    const closeOnDesktop = () => {
      setAccountOpen(false);
      if (desktop.matches) setOpen(false);
    };

    desktop.addEventListener("change", closeOnDesktop);

    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  const links =
    role === "mod"
      ? modLinks
      : role === "admin"
        ? adminLinks
        : role === "user"
          ? energyEnabled()
            ? [...userLinks, energyLink]
            : userLinks
          : [];

  const isAuthPage = ["/login", "/register", "/forgot-password"].includes(location.pathname);

  const avatarClass = role === "mod" ? "avatar-btn mod" : role === "admin" ? "avatar-btn admin" : "avatar-btn";

  const homeLink =
    role === "mod"
      ? "/moderator/dashboard"
      : role === "admin"
        ? "/admin/dashboard"
        : role === "user"
          ? "/user/dashboard"
          : "/";

  const isActive = (link) => {
    const path = location.pathname;

    if (path === link.to) return true;

    if (role === "mod") {
      return (
        link.to === "/moderator/review" && (path.startsWith("/moderator/review/") || path === "/moderator/reports")
      );
    }

    if (role === "user") {
      return path.startsWith(`${link.to}/`) || (link.to === "/user/dashboard" && path === "/user");
    }

    if (role !== "admin") return false;

    if (link.label === "Review") {
      return path === "/admin/reports" || (path.startsWith("/admin/review/") && path !== "/admin/review/history");
    }

    if (link.label === "People") {
      return path === "/admin/moderators";
    }

    if (link.label === "Content") {
      return path.startsWith("/admin/tides/") || path === "/admin/categories";
    }

    if (link.label === "Insights") {
      return path === "/admin/review/history" || path.startsWith("/admin/energy");
    }

    return false;
  };

  const profilePath = role === "admin" ? "/admin/profile" : role === "mod" ? "/moderator/profile" : "/user/profile";

  // While a saved session is still being restored the role is unknown. Showing the signed-out
  // links would flash the landing-page navigation, so draw a placeholder with the same structure
  // and classes as the real bar: the logo stays put and the space for links and the account area
  // is reserved, so nothing moves when the real navigation arrives.
  if (sessionReady === false && !role) {
    return (
      <nav className="nav nav-restoring" aria-label="Main navigation" aria-busy="true">
        <div className="wrap nav-grid">
          <Link className="brand" to="/">
            {WAVE}
            <span>TideTrace</span>
          </Link>
          <div className="nav-right" aria-hidden="true">
            <span className="avatar-btn nav-sk" />
            <span className="nav-sk nav-sk-menu" />
          </div>
          <div className="nav-panel" aria-hidden="true">
            <ul className="nav-links">
              {hintedLinks().map((link) => (
                <li key={link.to}>
                  {/* eslint-disable-next-line jsx-a11y/anchor-is-valid -- placeholder while the session restores, hidden from assistive tech; <a> keeps the link layout */}
                  <a>
                    {link.icon && <span style={{ width: 16, height: 16, flex: "none" }} />}
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
            <div className="nav-actions">
              {readRoleHint() !== "user" && (
                <span className="role-tag nav-sk">{readRoleHint() === "mod" ? "Moderator" : "Admin"}</span>
              )}
              <div className="account-menu">
                <span className="btn ghost sm account-menu__toggle nav-sk">Account</span>
              </div>
            </div>
          </div>
        </div>
      </nav>
    );
  }

  return (
    <nav ref={navRef} className={`nav ${open ? "open" : ""}`} aria-label="Main navigation">
      <div className="wrap nav-grid">
        <Link className="brand" to={homeLink} onClick={() => setOpen(false)}>
          {WAVE}
          <span>TideTrace</span>
        </Link>

        <div className="nav-right">
          {role === "user" && energyEnabled() && <EnergyPill />}

          {role && <NotificationMenu onNavigate={() => setOpen(false)} />}

          {role && (
            <div ref={accountRef} className={`account-menu${accountOpen ? " is-open" : ""}`}>
              <button
                ref={accountToggleRef}
                type="button"
                className="account-menu__toggle"
                aria-label="Account menu"
                aria-haspopup="true"
                aria-expanded={accountOpen}
                aria-controls="account-menu-panel"
                onClick={() => setAccountOpen((previous) => !previous)}
              >
                <span className={avatarClass}>
                  <ProfileAvatar />
                </span>
                <span className="account-menu__chevron" aria-hidden="true">
                  <svg
                    width={12}
                    height={12}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={3.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </span>
              </button>

              <div id="account-menu-panel" className="account-menu__panel">
                {accountOpen && (
                  <p className="account-menu__who">
                    <b>{profile?.display_name || "Your account"}</b>
                    {role !== "user" && <span>{role === "mod" ? "Moderator" : "Admin"}</span>}
                  </p>
                )}

                <button
                  type="button"
                  className="btn ghost sm nav-profile"
                  onClick={() => {
                    setOpen(false);
                    setAccountOpen(false);
                    navigate(profilePath);
                  }}
                >
                  {role === "user" ? "Settings" : "Change profile"}
                </button>

                {role === "admin" && (
                  <button
                    type="button"
                    className="btn ghost sm nav-profile"
                    onClick={() => {
                      setOpen(false);
                      setAccountOpen(false);
                      navigate("/admin/settings");
                    }}
                  >
                    Platform settings
                  </button>
                )}

                <button
                  type="button"
                  className="btn ghost sm nav-logout"
                  onClick={() => {
                    setOpen(false);
                    setAccountOpen(false);
                    logout();
                    navigate("/login", { replace: true });
                  }}
                >
                  Log out
                </button>
              </div>
            </div>
          )}

          <button
            ref={menuRef}
            type="button"
            className="menu-btn"
            aria-label="Menu"
            aria-controls="main-navigation-panel"
            aria-expanded={open}
            onClick={() => setOpen((previous) => !previous)}
          >
            <svg
              aria-hidden="true"
              width={22}
              height={22}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path d={open ? "M6 6l12 12M6 18 18 6" : "M3 6h18M3 12h18M3 18h18"} />
            </svg>
          </button>
        </div>

        {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- closes the mobile menu when a link inside is used; the links themselves work by keyboard */}
        <div
          id="main-navigation-panel"
          className="nav-panel"
          onClick={(event) => {
            if (event.target.closest("a")) {
              setOpen(false);
            }
          }}
        >
          {role ? (
            <ul className="nav-links">
              {links.map((link) => (
                <li key={link.to}>
                  <Link
                    aria-current={isActive(link) ? "page" : undefined}
                    className={isActive(link) ? "on" : ""}
                    to={link.to}
                  >
                    {link.icon && <AdminIcon name={link.icon} size={16} />}

                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="nav-links">
              {[
                ["home-mission", "Our Mission"],
                ["home-features", "Features"],
                ["home-impact", "Impact"],
                ["home-how", "How it Works"],
              ].map(([id, label]) => (
                <li key={id}>{isAuthPage ? <Link to={`/#${id}`}>{label}</Link> : <a href={`#${id}`}>{label}</a>}</li>
              ))}
            </ul>
          )}

          <div className="nav-actions">
            {role ? (
              <>
                {role !== "user" && (
                  <span
                    className="role-tag"
                    style={{
                      background: role === "mod" ? "var(--teal)" : "var(--blue)",
                    }}
                  >
                    {role === "mod" ? "Moderator" : "Admin"}
                  </span>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() => {
                    setOpen(false);
                    navigate("/login");
                  }}
                >
                  Log in
                </button>

                <button
                  type="button"
                  className="btn clay sm"
                  onClick={() => {
                    setOpen(false);
                    navigate("/register");
                  }}
                >
                  Join TideTrace
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </nav>
  );
}
