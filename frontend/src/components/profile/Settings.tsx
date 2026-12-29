import React, { useEffect, useState } from "react";
import apiClient from "services/httpClient";
import { requestPasswordReset } from "services/authService";
import { Link, useNavigate } from "react-router-dom";
import PageContainer from "components/common/PageContainer";
import { useAuth } from "contexts/AuthContext";
import { GlassCard } from "components/ui";
import { UserProfile } from "types/api";
import { useTranslation } from "react-i18next";

function Settings() {
  const { logoutUser, loadSettings, completeOAuthLogin } = useAuth();
  const navigate = useNavigate();
  const { t } = useTranslation();

  const [emailReminderPreference, setEmailReminderPreference] =
    useState("none");
  const [profileData, setProfileData] = useState({
    username: "",
    email: "",
    first_name: "",
    last_name: "",
  });
  const [successMessage, setSuccessMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [hasPassword, setHasPassword] = useState(true);
  // The saved address, not the one being edited in the form.
  const [accountEmail, setAccountEmail] = useState("");
  const [sendingPasswordLink, setSendingPasswordLink] = useState(false);
  const [loading, setLoading] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [animationsEnabled, setAnimationsEnabled] = useState(true);
  const [emailPreferences, setEmailPreferences] = useState({
    reminders: true,
    streak_alerts: true,
    weekly_digest: true,
    billing_alerts: true,
    marketing: false,
    /** Must round-trip with GET /user/settings/ so PATCH does not drop server fields. */
    push_notifications: true,
  });

  useEffect(() => {
    let isMounted = true;
    const fetchSettings = async () => {
      try {
        setLoading(true);
        const data = await loadSettings();
        if (!isMounted || !data) return;

        const profile = (data as { profile?: UserProfile }).profile || {};
        const pref = String(
          (data as { email_reminder_preference?: unknown })
            .email_reminder_preference || "none"
        );
        setEmailReminderPreference(pref === "daily" ? "weekly" : pref);
        setSoundEnabled(
          Boolean((data as { sound_enabled?: boolean }).sound_enabled ?? true)
        );
        setAnimationsEnabled(
          Boolean(
            (data as { animations_enabled?: boolean }).animations_enabled ??
            true
          )
        );
        setHasPassword(
          (data as { has_password?: boolean }).has_password !== false
        );
        const prefs = (data as { email_preferences?: Record<string, unknown> })
          .email_preferences;
        setEmailPreferences({
          reminders: Boolean(prefs?.reminders ?? true),
          streak_alerts: Boolean(prefs?.streak_alerts ?? true),
          weekly_digest: Boolean(prefs?.weekly_digest ?? true),
          billing_alerts: Boolean(prefs?.billing_alerts ?? true),
          marketing: Boolean(prefs?.marketing ?? false),
          push_notifications: Boolean(prefs?.push_notifications ?? true),
        });
        setAccountEmail(String((profile as UserProfile).email || ""));
        setProfileData({
          username: String((profile as UserProfile).username || ""),
          email: String((profile as UserProfile).email || ""),
          first_name: String((profile as UserProfile).first_name || ""),
          last_name: String((profile as UserProfile).last_name || ""),
        });
      } catch (error) {
        console.error("Error fetching settings:", error);
        setErrorMessage(t("settings.errors.loadSettings"));
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };
    fetchSettings();
    return () => {
      isMounted = false;
    };
  }, [loadSettings, t]);

  const handleSaveSettings = async () => {
    try {
      setErrorMessage("");
      await apiClient.patch("/user/settings/", {
        profile: {
          username: profileData.username,
          email: profileData.email,
          first_name: profileData.first_name,
          last_name: profileData.last_name,
        },
        email_reminder_preference: emailReminderPreference,
        email_preferences: {
          ...emailPreferences,
          reminder_frequency: emailReminderPreference,
        },
        sound_enabled: soundEnabled,
        animations_enabled: animationsEnabled,
      });

      setAccountEmail(profileData.email);
      setSuccessMessage(t("settings.success.updated"));
      setTimeout(() => setSuccessMessage(""), 3000);

      await loadSettings({ force: true });
    } catch (error) {
      console.error("Error updating settings:", error);
      setErrorMessage(t("settings.errors.saveSettings"));
    }
  };

  const handleInputChange = (event) => {
    const { name, value } = event.target;
    setProfileData((prev) => ({ ...prev, [name]: value }));
  };

  const handleChangePassword = async () => {
    setSuccessMessage("");
    setErrorMessage("");

    if (!currentPassword || !newPassword || !confirmPassword) {
      setErrorMessage(t("settings.errors.passwordFields"));
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage(t("settings.errors.passwordMismatch"));
      return;
    }

    if (newPassword.length < 8) {
      setErrorMessage(t("settings.errors.passwordLength"));
      return;
    }

    try {
      const { data } = await apiClient.post("/change-password/", {
        current_password: currentPassword,
        new_password: newPassword,
        confirm_password: confirmPassword,
      });

      // Backend revoked all prior refresh tokens (incl. this tab's). Adopt the
      // fresh pair it returned so we don't get logged out on the next refresh.
      if (data?.access) {
        await completeOAuthLogin(data.access, data.refresh ?? null);
      }

      setSuccessMessage(t("settings.success.passwordUpdated"));
      setTimeout(() => setSuccessMessage(""), 3000);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (error: unknown) {
      const e = error as {
        response?: { data?: { error?: string; detail?: string } };
      };
      const message =
        e?.response?.data?.error ||
        e?.response?.data?.detail ||
        t("settings.errors.passwordUpdate");
      setErrorMessage(message);
    }
  };

  const handleSendPasswordLink = async () => {
    setSuccessMessage("");
    setErrorMessage("");
    setSendingPasswordLink(true);
    try {
      await requestPasswordReset(accountEmail);
      setSuccessMessage(
        t("settings.password.addSent", { email: accountEmail })
      );
    } catch {
      setErrorMessage(t("auth.forgotPassword.error"));
    } finally {
      setSendingPasswordLink(false);
    }
  };

  const handleDeleteAccount = async () => {
    setErrorMessage("");
    if (!isConfirmingDelete) {
      setIsConfirmingDelete(true);
      return;
    }

    if (hasPassword && !deletePassword) {
      setErrorMessage(t("settings.errors.deletePassword"));
      return;
    }

    try {
      await apiClient.delete("/delete-account/", {
        data: hasPassword ? { password: deletePassword } : {},
      });

      logoutUser();
      navigate("/");
    } catch (error: unknown) {
      if (
        (error as { response?: { status?: number } })?.response?.status === 400
      ) {
        setErrorMessage(t("settings.errors.incorrectPassword"));
      } else {
        setErrorMessage(t("settings.errors.deleteAccount"));
      }
      setIsConfirmingDelete(false);
      setDeletePassword("");
    }
  };

  return (
    <PageContainer maxWidth="4xl">
      {successMessage && (
        <GlassCard
          padding="md"
          className="border-[color:var(--accent,#ffd700)]/35 bg-[color:var(--accent,#ffd700)]/10 text-sm text-[color:var(--accent,#ffd700)] shadow-[color:var(--accent,#ffd700)]/10"
        >
          {successMessage}
        </GlassCard>
      )}

      {errorMessage && (
        <GlassCard
          padding="md"
          className="border-[color:var(--color-state-error)]/40 bg-[color:var(--color-state-error)]/10 text-sm text-[color:var(--color-state-error)] shadow-[color:var(--color-state-error)]/10"
        >
          {errorMessage}
        </GlassCard>
      )}

      <GlassCard padding="xl" className="transition-colors">
        {loading ? (
          <div className="flex h-72 items-center justify-center">
            <div className="h-12 w-12 animate-spin rounded-full border-2 border-[color:var(--accent,#ffd700)] border-t-transparent" />
          </div>
        ) : (
          <div className="space-y-10 px-6 py-8 sm:px-10 sm:py-12">
            <section className="space-y-6">
              <header>
                <h4 className="text-lg font-semibold text-content-primary">
                  {t("settings.profile.title")}
                </h4>
                <p className="text-sm text-content-muted">
                  {t("settings.profile.subtitle")}
                </p>
              </header>

              <div className="grid gap-6 md:grid-cols-2">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-content-muted">
                    {t("settings.profile.firstName")}
                  </label>
                  <input
                    type="text"
                    name="first_name"
                    value={profileData.first_name}
                    onChange={handleInputChange}
                    className="w-full rounded-lg border border-[color:var(--color-border-default)] bg-[color:var(--input-bg,#ffffff)] px-4 py-3 text-content-primary shadow-sm transition focus:border-[color:var(--accent,#ffd700)] focus:outline-none focus:ring-2 focus:ring-[color:var(--accent,#ffd700)]/30"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium text-content-muted">
                    {t("settings.profile.lastName")}
                  </label>
                  <input
                    type="text"
                    name="last_name"
                    value={profileData.last_name}
                    onChange={handleInputChange}
                    className="w-full rounded-lg border border-[color:var(--color-border-default)] bg-[color:var(--input-bg,#ffffff)] px-4 py-3 text-content-primary shadow-sm transition focus:border-[color:var(--accent,#ffd700)] focus:outline-none focus:ring-2 focus:ring-[color:var(--accent,#ffd700)]/30"
                  />
                </div>
              </div>

              <div className="grid gap-6 md:grid-cols-2">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-content-muted">
                    {t("settings.profile.username")}
                  </label>
                  <input
                    type="text"
                    name="username"
                    value={profileData.username}
                    onChange={handleInputChange}
                    className="w-full rounded-lg border border-[color:var(--color-border-default)] bg-[color:var(--input-bg,#ffffff)] px-4 py-3 text-content-primary shadow-sm transition focus:border-[color:var(--accent,#ffd700)] focus:outline-none focus:ring-2 focus:ring-[color:var(--accent,#ffd700)]/30"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium text-content-muted">
                    {t("settings.profile.email")}
                  </label>
                  <input
                    type="email"
                    name="email"
                    value={profileData.email}
                    onChange={handleInputChange}
                    className="w-full rounded-lg border border-[color:var(--color-border-default)] bg-[color:var(--input-bg,#ffffff)] px-4 py-3 text-content-primary shadow-sm transition focus:border-[color:var(--accent,#ffd700)] focus:outline-none focus:ring-2 focus:ring-[color:var(--accent,#ffd700)]/30"
                  />
                </div>
              </div>
            </section>

            <section className="space-y-6">
              <header>
                <h4 className="text-lg font-semibold text-content-primary">
                  {t("settings.preferences.title")}
                </h4>
                <p className="text-sm text-content-muted">
                  {t("settings.preferences.subtitle")}
                </p>
              </header>

              <div className="space-y-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-content-muted">
                    {t("settings.preferences.emailReminders")}
                  </label>
                  <select
                    value={emailReminderPreference}
                    onChange={(event) =>
                      setEmailReminderPreference(event.target.value)
                    }
                    className="w-full rounded-lg border border-[color:var(--color-border-default)] bg-[color:var(--input-bg,#ffffff)] px-4 py-3 text-content-primary shadow-sm transition focus:border-[color:var(--accent,#ffd700)] focus:outline-none focus:ring-2 focus:ring-[color:var(--accent,#ffd700)]/30"
                  >
                    <option value="none">
                      {t("settings.preferences.reminders.none")}
                    </option>
                    <option value="weekly">
                      {t("settings.preferences.reminders.weekly")}
                    </option>
                    <option value="monthly">
                      {t("settings.preferences.reminders.monthly")}
                    </option>
                  </select>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <label className="flex items-center gap-3 text-sm text-content-muted">
                    <input
                      type="checkbox"
                      checked={emailPreferences.reminders}
                      onChange={(event) =>
                        setEmailPreferences((prev) => ({
                          ...prev,
                          reminders: event.target.checked,
                        }))
                      }
                      className="h-4 w-4 rounded border border-[color:var(--color-border-default)] text-[color:var(--color-brand-primary)] focus:ring-[color:var(--accent,#ffd700)]"
                    />
                    {t("settings.preferences.emailTypes.reminders")}
                  </label>
                  <label className="flex items-center gap-3 text-sm text-content-muted">
                    <input
                      type="checkbox"
                      checked={emailPreferences.weekly_digest}
                      onChange={(event) =>
                        setEmailPreferences((prev) => ({
                          ...prev,
                          weekly_digest: event.target.checked,
                        }))
                      }
                      className="h-4 w-4 rounded border border-[color:var(--color-border-default)] text-[color:var(--color-brand-primary)] focus:ring-[color:var(--accent,#ffd700)]"
                    />
                    {t("settings.preferences.emailTypes.weeklyDigest")}
                  </label>
                  <label className="flex items-center gap-3 text-sm text-content-muted">
                    <input
                      type="checkbox"
                      checked={emailPreferences.streak_alerts}
                      onChange={(event) =>
                        setEmailPreferences((prev) => ({
                          ...prev,
                          streak_alerts: event.target.checked,
                        }))
                      }
                      className="h-4 w-4 rounded border border-[color:var(--color-border-default)] text-[color:var(--color-brand-primary)] focus:ring-[color:var(--accent,#ffd700)]"
                    />
                    {t("settings.preferences.emailTypes.streakAlerts")}
                  </label>
                  <label className="flex items-center gap-3 text-sm text-content-muted">
                    <input
                      type="checkbox"
                      checked={emailPreferences.billing_alerts}
                      onChange={(event) =>
                        setEmailPreferences((prev) => ({
                          ...prev,
                          billing_alerts: event.target.checked,
                        }))
                      }
                      className="h-4 w-4 rounded border border-[color:var(--color-border-default)] text-[color:var(--color-brand-primary)] focus:ring-[color:var(--accent,#ffd700)]"
                    />
                    {t("settings.preferences.emailTypes.billingAlerts")}
                  </label>
                  <label className="flex items-center gap-3 text-sm text-content-muted md:col-span-2">
                    <input
                      type="checkbox"
                      checked={emailPreferences.marketing}
                      onChange={(event) =>
                        setEmailPreferences((prev) => ({
                          ...prev,
                          marketing: event.target.checked,
                        }))
                      }
                      className="h-4 w-4 rounded border border-[color:var(--color-border-default)] text-[color:var(--color-brand-primary)] focus:ring-[color:var(--accent,#ffd700)]"
                    />
                    {t("settings.preferences.emailTypes.marketing")}
                  </label>
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium text-content-muted">
                    {t("settings.preferences.lessonSounds")}
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={soundEnabled}
                      onChange={(event) =>
                        setSoundEnabled(event.target.checked)
                      }
                      className="h-4 w-4 rounded border border-[color:var(--color-border-default)] text-[color:var(--color-brand-primary)] focus:ring-[color:var(--accent,#ffd700)]"
                    />
                    <span className="text-sm text-content-muted">
                      {t("settings.preferences.soundsHint")}
                    </span>
                  </div>
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium text-content-muted">
                    {t("settings.preferences.animations")}
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={animationsEnabled}
                      onChange={(event) =>
                        setAnimationsEnabled(event.target.checked)
                      }
                      className="h-4 w-4 rounded border border-[color:var(--color-border-default)] text-[color:var(--color-brand-primary)] focus:ring-[color:var(--accent,#ffd700)]"
                    />
                    <span className="text-sm text-content-muted">
                      {t("settings.preferences.animationsHint")}
                    </span>
                  </div>
                </div>
              </div>
            </section>

            <section className="space-y-6">
              <header>
                <h4 className="text-lg font-semibold text-content-primary">
                  {t(
                    hasPassword
                      ? "settings.password.title"
                      : "settings.password.addTitle"
                  )}
                </h4>
                <p className="text-sm text-content-muted">
                  {t(
                    hasPassword
                      ? "settings.password.subtitle"
                      : accountEmail
                        ? "settings.password.addBody"
                        : "settings.password.addNoEmail"
                  )}
                </p>
              </header>

              {hasPassword ? (
                <>
                  <div className="grid gap-6 md:grid-cols-2">
                    <div className="space-y-2 md:col-span-2">
                      <label className="text-sm font-medium text-content-muted">
                        {t("settings.password.current")}
                      </label>
                      <input
                        type="password"
                        value={currentPassword}
                        onChange={(event) =>
                          setCurrentPassword(event.target.value)
                        }
                        className="w-full rounded-lg border border-[color:var(--color-border-default)] bg-[color:var(--input-bg,#ffffff)] px-4 py-3 text-content-primary shadow-sm transition focus:border-[color:var(--accent,#ffd700)] focus:outline-none focus:ring-2 focus:ring-[color:var(--accent,#ffd700)]/30"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-medium text-content-muted">
                        {t("settings.password.new")}
                      </label>
                      <input
                        type="password"
                        value={newPassword}
                        onChange={(event) => setNewPassword(event.target.value)}
                        className="w-full rounded-lg border border-[color:var(--color-border-default)] bg-[color:var(--input-bg,#ffffff)] px-4 py-3 text-content-primary shadow-sm transition focus:border-[color:var(--accent,#ffd700)] focus:outline-none focus:ring-2 focus:ring-[color:var(--accent,#ffd700)]/30"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-medium text-content-muted">
                        {t("settings.password.confirm")}
                      </label>
                      <input
                        type="password"
                        value={confirmPassword}
                        onChange={(event) =>
                          setConfirmPassword(event.target.value)
                        }
                        className="w-full rounded-lg border border-[color:var(--color-border-default)] bg-[color:var(--input-bg,#ffffff)] px-4 py-3 text-content-primary shadow-sm transition focus:border-[color:var(--accent,#ffd700)] focus:outline-none focus:ring-2 focus:ring-[color:var(--accent,#ffd700)]/30"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleChangePassword}
                    className="inline-flex items-center justify-center rounded-lg border border-[color:var(--color-border-default)] bg-[color:var(--color-surface-card)] px-4 py-2.5 text-sm font-semibold text-content-muted shadow-sm transition hover:border-[color:var(--accent,#ffd700)] hover:text-[color:var(--accent,#ffd700)] focus:outline-none focus:ring-2 focus:ring-[color:var(--accent,#ffd700)]/40"
                  >
                    {t("settings.password.update")}
                  </button>
                </>
              ) : accountEmail ? (
                <button
                  type="button"
                  disabled={sendingPasswordLink}
                  onClick={handleSendPasswordLink}
                  className="inline-flex items-center justify-center rounded-lg border border-[color:var(--color-border-default)] bg-[color:var(--color-surface-card)] px-4 py-2.5 text-sm font-semibold text-content-muted shadow-sm transition hover:border-[color:var(--accent,#ffd700)] hover:text-[color:var(--accent,#ffd700)] focus:outline-none focus:ring-2 focus:ring-[color:var(--accent,#ffd700)]/40 disabled:opacity-60"
                >
                  {t("settings.password.addSend")}
                </button>
              ) : null}

              <div className="flex flex-wrap items-center gap-3 text-xs text-content-muted">
                <button
                  type="button"
                  className="font-semibold text-[color:var(--accent,#ffd700)] transition hover:text-[color:var(--accent,#ffd700)]/80"
                  onClick={() => window.UC_UI?.showSecondLayer?.()}
                >
                  {t("settings.privacy.settings")}
                </button>
                <span>•</span>
                <Link
                  to="/cookie-policy"
                  className="font-semibold text-[color:var(--accent,#ffd700)] transition hover:text-[color:var(--accent,#ffd700)]/80"
                >
                  {t("settings.privacy.cookiePolicy")}
                </Link>
                <span>•</span>
                <Link
                  to="/privacy-policy"
                  className="font-semibold text-[color:var(--accent,#ffd700)] transition hover:text-[color:var(--accent,#ffd700)]/80"
                >
                  {t("settings.privacy.privacyPolicy")}
                </Link>
                <span>•</span>
                <Link
                  to="/financial-disclaimer"
                  className="font-semibold text-[color:var(--accent,#ffd700)] transition hover:text-[color:var(--accent,#ffd700)]/80"
                >
                  {t("settings.privacy.financialDisclaimer")}
                </Link>
              </div>
            </section>

            <section className="space-y-6">
              <header>
                <h4 className="text-lg font-semibold text-[color:var(--color-state-error)]">
                  {t("settings.danger.title")}
                </h4>
                <p className="text-sm text-content-muted">
                  {t("settings.danger.subtitle")}
                </p>
              </header>

              {!isConfirmingDelete ? (
                <button
                  type="button"
                  onClick={handleDeleteAccount}
                  className="inline-flex items-center justify-center rounded-lg border border-[color:var(--color-state-error)] bg-transparent px-4 py-2.5 text-sm font-semibold text-[color:var(--color-state-error)] shadow-sm transition hover:bg-[color:var(--color-state-error)]/10 focus:outline-none focus:ring-2 focus:ring-[color:var(--color-state-error)]/30"
                >
                  {t("settings.danger.deleteAccount")}
                </button>
              ) : (
                <div className="space-y-4 rounded-xl border border-[color:var(--color-state-error)]/30 bg-[color:var(--color-state-error)]/5 p-4 shadow-inner shadow-[color:var(--color-state-error)]/10">
                  <p className="text-sm text-[color:var(--color-state-error)]">
                    {t(
                      hasPassword
                        ? "settings.danger.confirmNote"
                        : "settings.danger.confirmNoteNoPassword"
                    )}
                  </p>
                  {hasPassword && (
                    <input
                      type="password"
                      value={deletePassword}
                      onChange={(event) =>
                        setDeletePassword(event.target.value)
                      }
                      placeholder={t("settings.danger.passwordPlaceholder")}
                      className="w-full rounded-lg border border-[color:var(--color-border-default)] bg-[color:var(--color-surface-card)] px-4 py-2.5 text-content-primary shadow-sm focus:border-[color:var(--color-state-error)] focus:outline-none focus:ring-2 focus:ring-[color:var(--color-state-error)]/30"
                    />
                  )}
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={handleDeleteAccount}
                      className="inline-flex flex-1 items-center justify-center rounded-lg bg-[color:var(--color-state-error)] px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-[color:var(--color-state-error)]/30 transition hover:shadow-lg hover:shadow-[color:var(--color-state-error)]/40 focus:outline-none focus:ring-2 focus:ring-[color:var(--color-state-error)]/40"
                    >
                      {t("settings.danger.confirmDeletion")}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsConfirmingDelete(false);
                        setDeletePassword("");
                        setErrorMessage("");
                      }}
                      className="inline-flex flex-1 items-center justify-center rounded-lg border border-[color:var(--color-border-default)] px-4 py-2.5 text-sm font-semibold text-content-muted transition hover:border-[color:var(--accent,#ffd700)] hover:text-[color:var(--accent,#ffd700)] focus:outline-none focus:ring-2 focus:ring-[color:var(--accent,#ffd700)]/40"
                    >
                      {t("settings.actions.cancel")}
                    </button>
                  </div>
                </div>
              )}
            </section>

            <div className="flex justify-end border-t border-[color:var(--color-border-default)] pt-6">
              <button
                type="button"
                onClick={handleSaveSettings}
                className="inline-flex items-center justify-center rounded-lg bg-[color:var(--color-brand-primary)] px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-[color:var(--accent,#ffd700)]/30 transition hover:shadow-lg hover:shadow-[color:var(--accent,#ffd700)]/40 focus:outline-none focus:ring-2 focus:ring-[color:var(--accent,#ffd700)]/40"
              >
                {t("settings.actions.save")}
              </button>
            </div>
          </div>
        )}
      </GlassCard>
    </PageContainer>
  );
}

export default Settings;
