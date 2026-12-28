import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  MoonStarsFill,
  SunFill,
  BoxArrowRight,
  ChevronDown,
} from "components/ui/icons";
import { useTheme } from "../../contexts/ThemeContext";
import { useAuth } from "contexts/AuthContext";
import { useAdmin } from "contexts/AdminContext";
import { GlassContainer } from "components/ui";
import LanguageSelector from "components/common/LanguageSelector";
import { UserProfile } from "types/api";
import { DEFAULT_AVATAR_URL } from "constants/defaultAvatar";
import { useTranslation } from "react-i18next";
import { GarzoniIcon } from "components/ui/garzoniIcons";
import { getMediaBaseUrl } from "services/backendUrl";

const NAV_ITEMS = [
  { path: "/all-topics", key: "nav.dashboard", icon: "🏠", label: "Dashboard" },
  { path: "/exercises", key: "nav.exercises", icon: "💪", label: "Exercises" },
  { path: "/tools", key: "nav.tools", icon: "🛠️", label: "Tools" },
  { path: "/missions", key: "nav.missions", icon: "🎯", label: "Missions" },
  {
    path: "/leaderboards",
    key: "nav.leaderboards",
    icon: "🏆",
    label: "Leaderboards",
  },
  { path: "/rewards", key: "nav.rewards", icon: "🎁", label: "Rewards" },
  { path: "/support", key: "nav.support", icon: "❓", label: "Support" },
];

// Shown to logged-out visitors on public pages (e.g. /learn, /guides). The app
// nav items above all require auth, so exposing them (plus the profile/account
// menu) to unauthenticated users leaks the app surface — these public,
// already-indexable pages are all a signed-out visitor should see.
const PUBLIC_NAV_ITEMS = [
  { path: "/learn", key: "nav.freeLessons", icon: "📚", label: "Free Lessons" },
  { path: "/guides", key: "nav.guides", icon: "📖", label: "Guides" },
];

/** Dashboard spans both All Topics and Personalized Path routes. */
function isDashboardRoutePath(pathname: string) {
  return (
    pathname === "/all-topics" ||
    pathname === "/personalized-path" ||
    pathname.startsWith("/personalized-path/")
  );
}

function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const profileAccountButtonRef = useRef<HTMLButtonElement | null>(null);
  const profileDropdownPortalRef = useRef<HTMLDivElement | null>(null);
  const { t } = useTranslation();
  const { darkMode, toggleDarkMode } = useTheme();
  const {
    profile,
    user,
    loadProfile,
    logoutUser,
    isAuthenticated,
    isInitialized,
  } = useAuth();
  const { adminMode, canAdminister, toggleAdminMode } = useAdmin();
  const navigate = useNavigate();
  const location = useLocation();
  const mediaBase = getMediaBaseUrl();
  const garzoniLogo = darkMode
    ? `${mediaBase}/media/logo/garzoni-logo-white-rectangular.png`
    : `${mediaBase}/media/logo/garzoni-logo-black-rectangular.png`;

  const navItems = useMemo(() => {
    if (!isAuthenticated) {
      return PUBLIC_NAV_ITEMS;
    }
    return adminMode && canAdminister
      ? [
          ...NAV_ITEMS,
          {
            path: "/analytics",
            key: "nav.conversions",
            icon: "📈",
            label: "Analytics",
          },
        ]
      : NAV_ITEMS;
  }, [adminMode, canAdminister, isAuthenticated]);

  useEffect(() => {
    const closeOnResize = () => {
      if (window.innerWidth >= 768) {
        setMenuOpen(false);
      } else {
        setProfileMenuOpen(false);
      }
    };

    window.addEventListener("resize", closeOnResize);
    return () => window.removeEventListener("resize", closeOnResize);
  }, []);

  useLayoutEffect(() => {
    if (!profileMenuOpen) {
      return;
    }
    const updateDropdownPosition = () => {
      const btn = profileAccountButtonRef.current;
      const panel = profileDropdownPortalRef.current;
      if (!btn || !panel) {
        return;
      }
      const r = btn.getBoundingClientRect();
      panel.style.top = `${Math.round(r.bottom + 8)}px`;
      panel.style.right = `${Math.max(12, Math.round(window.innerWidth - r.right))}px`;
    };
    updateDropdownPosition();
    window.addEventListener("resize", updateDropdownPosition);
    document.addEventListener("scroll", updateDropdownPosition, true);
    return () => {
      window.removeEventListener("resize", updateDropdownPosition);
      document.removeEventListener("scroll", updateDropdownPosition, true);
    };
  }, [profileMenuOpen]);

  useEffect(() => {
    if (!profileMenuOpen) {
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (profileMenuRef.current?.contains(target)) {
        return;
      }
      if (profileDropdownPortalRef.current?.contains(target)) {
        return;
      }
      setProfileMenuOpen(false);
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [profileMenuOpen]);

  const toggleMenu = () => setMenuOpen((prev) => !prev);
  const closeMenu = () => setMenuOpen(false);

  const createLinkClassName =
    (extraClasses = "") =>
    ({ isActive }) =>
      [
        "relative z-10 inline-flex h-7 items-center justify-center gap-1 rounded-full border border-[color:var(--color-border-default,var(--color-border-default))] bg-[color:var(--color-surface-card,var(--color-surface-card))]/80 px-3 text-xs font-semibold text-[color:var(--color-icon-muted,var(--color-text-muted))] shadow-sm transition-all duration-300 ease-in-out focus:outline-none focus:ring-2 focus:ring-[color:var(--color-brand-primary)]/40 touch-manipulation sm:h-[34px] md:h-[36px] lg:h-[38px] xl:h-10",
        isActive
          ? "border-[color:var(--color-brand-primary,var(--color-brand-primary))] bg-[color:var(--color-brand-primary,var(--color-brand-primary))] text-[color:var(--color-text-inverse,#ffffff)] shadow-md hover:border-[color:var(--color-brand-primary,var(--color-brand-primary))] hover:bg-[color:var(--color-brand-primary,var(--color-brand-primary))]/90 hover:text-[color:var(--color-text-inverse,#ffffff)] focus:ring-[color:var(--color-brand-primary)]/40"
          : "border-[color:var(--color-border-default,var(--color-border-default))] bg-[color:var(--color-surface-card,var(--color-surface-card))]/80 text-[color:var(--color-icon-muted,var(--color-text-muted))] hover:border-[color:var(--color-border-default,var(--color-border-default))] hover:bg-[color:var(--color-surface-elevated,var(--color-surface-card))]/90 hover:text-[color:var(--color-text-primary,var(--color-text-primary))] focus:ring-[color:var(--color-brand-primary)]/40",
        extraClasses,
      ]
        .filter(Boolean)
        .join(" ");

  const menuVisibility = menuOpen ? "flex" : "hidden";

  useEffect(() => {
    if (!isInitialized || !isAuthenticated) {
      return;
    }
    if (!profile) {
      loadProfile().catch(() => undefined);
    }
  }, [isAuthenticated, isInitialized, loadProfile, profile]);

  const avatarSrc = useMemo(() => {
    const candidate =
      (profile as UserProfile)?.user_data?.profile_avatar ||
      (profile as UserProfile)?.user_data?.profile_avatar_url ||
      (profile as UserProfile)?.profile_avatar ||
      (profile as UserProfile)?.profile_avatar_url ||
      (profile as UserProfile)?.avatar ||
      (profile as UserProfile)?.avatar_url ||
      (user as UserProfile)?.profile_avatar ||
      (user as UserProfile)?.avatar ||
      (user as UserProfile)?.avatar_url;

    return String(candidate || DEFAULT_AVATAR_URL);
  }, [profile, user]);

  const handleDarkModeToggle = () => toggleDarkMode(!darkMode);

  const handleProfileClick = () => {
    navigate("/profile");
    closeMenu();
    setProfileMenuOpen(false);
  };

  const handleSettingsClick = () => {
    navigate("/settings");
    closeMenu();
    setProfileMenuOpen(false);
  };

  const handleLogoutClick = async () => {
    closeMenu();
    setProfileMenuOpen(false);
    try {
      await logoutUser?.();
    } finally {
      navigate("/login", { replace: true });
    }
  };

  const menuRowClass =
    "flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-[color:var(--color-icon-muted,var(--color-text-muted))] transition-colors hover:bg-[color:var(--color-border-default,var(--color-border-default))] hover:text-[color:var(--color-text-primary,var(--color-text-primary))] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-brand-primary)]/40";

  return (
    <nav
      className="app-navbar fixed left-0 right-0 top-0 z-[1200] px-3 transition-colors sm:px-4 lg:px-6 [--top-nav-height:56px] sm:[--top-nav-height:72px]"
      style={{
        backdropFilter: "blur(14px)",
        WebkitBackdropFilter: "blur(14px)",
        pointerEvents: "auto",
      }}
    >
      <div className="w-full pt-2 sm:pt-3">
        <GlassContainer
          variant="subtle"
          className="relative z-[1201] grid min-h-[56px] grid-cols-3 items-center gap-2 px-2 py-2 sm:min-h-[72px] sm:gap-4 sm:px-3 sm:py-3 md:gap-6 md:px-4"
          style={{ pointerEvents: "auto" }}
        >
          <div className="relative flex max-md:pl-2 items-center justify-start gap-2 sm:gap-3">
            <div className="relative h-full w-[140px] sm:w-[180px] md:w-[220px] lg:w-[250px]">
              <NavLink
                to={isAuthenticated ? "/all-topics" : "/"}
                onClick={closeMenu}
                aria-label="Garzoni home"
                className="app-navbar__brand absolute left-0 top-1/2 z-10 inline-flex -translate-y-1/2 items-center no-underline transition hover:opacity-90 hover:no-underline touch-manipulation"
                style={{ WebkitTapHighlightColor: "transparent" }}
              >
                <img
                  src={garzoniLogo}
                  alt="Garzoni"
                  className="relative top-0.5 h-12 w-auto object-contain sm:h-14 md:h-16 lg:h-20"
                  loading="eager"
                  decoding="async"
                />
              </NavLink>
            </div>
          </div>

          {/* Center: nav links on md+, utility icons on mobile */}
          <div className="hidden items-center justify-center md:flex">
            <div className="flex items-center justify-center gap-0.5 px-1 py-1 sm:gap-1 md:gap-1.5 lg:gap-2">
              {navItems.map((item) => {
                const dashboardNavActive =
                  item.path === "/all-topics" &&
                  isDashboardRoutePath(location.pathname);
                return (
                  <NavLink
                    key={item.path}
                    to={item.path}
                    className={({ isActive }) =>
                      createLinkClassName(
                        "relative z-10 no-underline hover:no-underline touch-manipulation"
                      )({ isActive: isActive || dashboardNavActive })
                    }
                    style={{ WebkitTapHighlightColor: "transparent" }}
                  >
                    <GarzoniIcon
                      name={item.icon}
                      size={16}
                      className="shrink-0 text-inherit"
                    />
                    <span className="hidden lg:inline">{t(item.key)}</span>
                  </NavLink>
                );
              })}
            </div>
          </div>
          <div className="flex items-center justify-center gap-1.5 sm:gap-2 md:hidden">
            <LanguageSelector />
            <button
              type="button"
              onClick={handleDarkModeToggle}
              aria-label={t("nav.ariaToggleDarkMode")}
              className="relative z-10 inline-flex h-7 w-7 items-center justify-center rounded-full border border-[color:var(--color-border-default,var(--color-border-default))] bg-[color:var(--color-surface-card,var(--color-surface-card))]/80 text-[color:var(--color-icon-muted,var(--color-text-muted))] shadow-sm transition-all duration-300 ease-in-out hover:border-[color:var(--color-border-default,var(--color-border-default))] hover:bg-[color:var(--color-surface-elevated,var(--color-surface-card))]/90 hover:text-[color:var(--color-text-primary,var(--color-text-primary))] focus:outline-none focus:ring-2 focus:ring-[color:var(--color-brand-primary)]/40 touch-manipulation sm:h-[34px] sm:w-[34px]"
              style={{ WebkitTapHighlightColor: "transparent" }}
            >
              {darkMode ? (
                <SunFill className="h-3.5 w-3.5 text-inherit transition-all duration-300 ease-in-out sm:h-[15px] sm:w-[15px]" />
              ) : (
                <MoonStarsFill className="h-3.5 w-3.5 text-inherit transition-all duration-300 ease-in-out sm:h-[15px] sm:w-[15px]" />
              )}
            </button>
            {isAuthenticated ? (
              <>
                <button
                  type="button"
                  onClick={handleLogoutClick}
                  aria-label={t("nav.ariaLogout")}
                  className="relative z-10 inline-flex h-7 w-7 items-center justify-center rounded-full border border-[color:var(--color-border-default,var(--color-border-default))] bg-[color:var(--color-surface-card,var(--color-surface-card))]/80 text-[color:var(--color-icon-muted,var(--color-text-muted))] shadow-sm transition-all duration-300 ease-in-out hover:border-[color:var(--color-border-default,var(--color-border-default))] hover:bg-[color:var(--color-surface-elevated,var(--color-surface-card))]/90 hover:text-[color:var(--color-text-primary,var(--color-text-primary))] focus:outline-none focus:ring-2 focus:ring-[color:var(--color-brand-primary)]/40 touch-manipulation sm:h-[34px] sm:w-[34px]"
                  style={{ WebkitTapHighlightColor: "transparent" }}
                >
                  <BoxArrowRight className="h-3.5 w-3.5 text-inherit transition-all duration-300 ease-in-out sm:h-[15px] sm:w-[15px]" />
                </button>
                <button
                  type="button"
                  onClick={handleProfileClick}
                  aria-label={t("nav.ariaGoToProfile")}
                  className="relative z-10 inline-flex h-7 w-7 items-center justify-center overflow-hidden rounded-full border border-[color:var(--color-border-default,var(--color-border-default))] bg-[color:var(--color-surface-card,var(--color-surface-card))]/80 shadow-sm transition-all duration-300 ease-in-out hover:border-[color:var(--color-border-default,var(--color-border-default))] hover:bg-[color:var(--color-surface-elevated,var(--color-surface-card))]/90 focus:outline-none focus:ring-2 focus:ring-[color:var(--color-brand-primary)]/40 touch-manipulation sm:h-[34px] sm:w-[34px]"
                  style={{ WebkitTapHighlightColor: "transparent" }}
                >
                  <img
                    src={avatarSrc}
                    alt={t("profile.avatarAlt")}
                    className="h-full w-full object-cover"
                    onError={(event) => {
                      if (event.currentTarget.src === DEFAULT_AVATAR_URL) {
                        return;
                      }
                      event.currentTarget.onerror = null;
                      event.currentTarget.src = DEFAULT_AVATAR_URL;
                    }}
                    referrerPolicy="no-referrer"
                  />
                </button>
              </>
            ) : (
              <NavLink
                to="/login"
                aria-label={t("nav.login")}
                className="relative z-10 inline-flex h-7 whitespace-nowrap items-center justify-center rounded-full border border-[color:var(--color-brand-primary,var(--color-brand-primary))] bg-[color:var(--color-brand-primary,var(--color-brand-primary))] px-3 text-xs font-semibold text-[color:var(--color-text-inverse,#ffffff)] shadow-sm transition-all duration-300 ease-in-out focus:outline-none focus:ring-2 focus:ring-[color:var(--color-brand-primary)]/40 touch-manipulation sm:h-[34px]"
                style={{ WebkitTapHighlightColor: "transparent" }}
              >
                {t("nav.login")}
              </NavLink>
            )}
          </div>

          {/* Right: utility icons on md+, burger only on mobile */}
          <div className="flex max-md:pr-2 items-center justify-end gap-1.5 sm:gap-2 md:gap-3 lg:gap-4">
            {isAuthenticated ? (
              <div
                className="relative z-10 hidden md:block"
                ref={profileMenuRef}
              >
                <button
                  ref={profileAccountButtonRef}
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={profileMenuOpen}
                  aria-label={t("nav.ariaAccountMenu")}
                  onClick={() => setProfileMenuOpen((open) => !open)}
                  className="relative z-10 inline-flex items-center gap-1 rounded-full border border-[color:var(--color-border-default,var(--color-border-default))] bg-[color:var(--color-surface-card,var(--color-surface-card))]/80 py-0.5 pl-0.5 pr-1.5 shadow-sm transition-all duration-300 ease-in-out hover:border-[color:var(--color-border-default,var(--color-border-default))] hover:bg-[color:var(--color-surface-elevated,var(--color-surface-card))]/90 focus:outline-none focus:ring-2 focus:ring-[color:var(--color-brand-primary)]/40 touch-manipulation md:pr-2"
                  style={{ WebkitTapHighlightColor: "transparent" }}
                >
                  <span className="relative inline-flex h-8 w-8 shrink-0 overflow-hidden rounded-full border border-[color:var(--color-border-default,var(--color-border-default))] md:h-9 md:w-9 lg:h-[38px] lg:w-[38px] xl:h-10 xl:w-10">
                    <img
                      src={avatarSrc}
                      alt=""
                      className="h-full w-full object-cover"
                      onError={(event) => {
                        if (event.currentTarget.src === DEFAULT_AVATAR_URL) {
                          return;
                        }
                        event.currentTarget.onerror = null;
                        event.currentTarget.src = DEFAULT_AVATAR_URL;
                      }}
                      referrerPolicy="no-referrer"
                    />
                  </span>
                  <ChevronDown
                    aria-hidden
                    className={`h-3.5 w-3.5 shrink-0 text-[color:var(--color-icon-muted,var(--color-text-muted))] transition-transform duration-200 md:h-4 md:w-4 ${
                      profileMenuOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {profileMenuOpen && typeof document !== "undefined"
                  ? createPortal(
                      <div
                        ref={profileDropdownPortalRef}
                        className="fixed z-[1300] w-[min(100vw-1.5rem,260px)] [isolation:isolate]"
                      >
                        <GlassContainer
                          variant="default"
                          role="menu"
                          aria-label={t("nav.ariaAccountMenu")}
                          className="w-full rounded-2xl py-2"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            className={menuRowClass}
                            onClick={handleProfileClick}
                          >
                            <GarzoniIcon
                              name="👤"
                              size={18}
                              className="shrink-0 text-inherit"
                            />
                            {t("nav.profile")}
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            className={menuRowClass}
                            onClick={handleSettingsClick}
                          >
                            <GarzoniIcon
                              name="⚙️"
                              size={18}
                              className="shrink-0 text-inherit"
                            />
                            {t("nav.settings")}
                          </button>
                          {canAdminister ? (
                            <button
                              type="button"
                              role="menuitemcheckbox"
                              aria-checked={adminMode}
                              aria-label={t("nav.ariaToggleAdminMode")}
                              className={`${menuRowClass} ${
                                adminMode
                                  ? "text-[color:var(--color-brand-primary,var(--color-brand-primary))]"
                                  : ""
                              }`}
                              onClick={() => toggleAdminMode()}
                            >
                              <GarzoniIcon
                                name="📈"
                                size={18}
                                className="shrink-0 text-inherit"
                              />
                              {adminMode
                                ? t("dashboard.header.adminMode")
                                : t("dashboard.header.enableAdmin")}
                            </button>
                          ) : null}
                          <div
                            className="my-2 h-px bg-[color:var(--color-border-default,var(--color-border-default))]"
                            aria-hidden
                          />
                          <LanguageSelector variant="menuSection" />
                          <div
                            className="my-2 h-px bg-[color:var(--color-border-default,var(--color-border-default))]"
                            aria-hidden
                          />
                          <button
                            type="button"
                            role="menuitem"
                            className={menuRowClass}
                            onClick={handleDarkModeToggle}
                            aria-label={t("nav.ariaToggleDarkMode")}
                          >
                            {darkMode ? (
                              <SunFill className="h-[18px] w-[18px] shrink-0 text-inherit" />
                            ) : (
                              <MoonStarsFill className="h-[18px] w-[18px] shrink-0 text-inherit" />
                            )}
                            {t("header.toggleDarkMode")}
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            className={menuRowClass}
                            onClick={handleLogoutClick}
                            aria-label={t("nav.ariaLogout")}
                          >
                            <BoxArrowRight className="h-[18px] w-[18px] shrink-0 text-inherit" />
                            {t("nav.ariaLogout")}
                          </button>
                        </GlassContainer>
                      </div>,
                      document.body
                    )
                  : null}
              </div>
            ) : (
              <div className="hidden items-center gap-2 md:flex">
                <NavLink
                  to="/login"
                  className="relative z-10 inline-flex h-9 items-center justify-center rounded-full border border-[color:var(--color-border-default,var(--color-border-default))] bg-[color:var(--color-surface-card,var(--color-surface-card))]/80 px-4 text-sm font-semibold text-[color:var(--color-text-primary,var(--color-text-primary))] shadow-sm transition hover:bg-[color:var(--color-surface-elevated,var(--color-surface-card))]/90 focus:outline-none focus:ring-2 focus:ring-[color:var(--color-brand-primary)]/40 touch-manipulation lg:h-10"
                >
                  {t("nav.login")}
                </NavLink>
                <NavLink
                  to="/register"
                  className="relative z-10 inline-flex h-9 items-center justify-center rounded-full border border-[color:var(--color-brand-primary,var(--color-brand-primary))] bg-[color:var(--color-brand-primary,var(--color-brand-primary))] px-4 text-sm font-semibold text-[color:var(--color-text-inverse,#ffffff)] shadow-sm transition hover:bg-[color:var(--color-brand-primary,var(--color-brand-primary))]/90 focus:outline-none focus:ring-2 focus:ring-[color:var(--color-brand-primary)]/40 touch-manipulation lg:h-10"
                >
                  {t("nav.signUp")}
                </NavLink>
              </div>
            )}
            <button
              type="button"
              className="relative z-10 inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[color:var(--color-border-default,var(--color-border-default))] text-[color:var(--color-icon-muted,var(--color-text-muted))] transition hover:border-[color:var(--color-border-default,var(--color-border-default))] hover:bg-[color:var(--color-surface-elevated,var(--color-surface-card))]/90 hover:text-[color:var(--color-text-primary,var(--color-text-primary))] focus:outline-none focus:ring-2 focus:ring-[color:var(--color-brand-primary)]/40 md:hidden touch-manipulation sm:h-10 sm:w-10"
              onClick={toggleMenu}
              aria-expanded={menuOpen}
              aria-label={t("nav.ariaToggleMenu")}
              style={{ WebkitTapHighlightColor: "transparent" }}
            >
              <GarzoniIcon
                name={menuOpen ? "xmark" : "bars"}
                size={20}
                className="text-inherit sm:h-[22px] sm:w-[22px]"
              />
            </button>
          </div>
        </GlassContainer>

        <GlassContainer
          variant="strong"
          className={`${menuVisibility} relative z-[1201] mt-3 flex-col gap-2 px-4 pb-4 pt-2 md:hidden`}
          style={{ pointerEvents: "auto" }}
        >
          {navItems.map((item) => {
            const dashboardNavActive =
              item.path === "/all-topics" &&
              isDashboardRoutePath(location.pathname);
            return (
              <NavLink
                key={item.path}
                to={item.path}
                className={({ isActive }) =>
                  createLinkClassName(
                    "relative z-10 no-underline hover:no-underline touch-manipulation"
                  )({ isActive: isActive || dashboardNavActive })
                }
                onClick={closeMenu}
                style={{ WebkitTapHighlightColor: "transparent" }}
              >
                <GarzoniIcon
                  name={item.icon}
                  size={16}
                  className="shrink-0 text-inherit"
                />
                <span>{t(item.key)}</span>
              </NavLink>
            );
          })}
        </GlassContainer>
      </div>
    </nav>
  );
}

export default Navbar;
