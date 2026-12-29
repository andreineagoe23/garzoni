import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Settings from "./Settings";

const mocks = vi.hoisted(() => ({
  loadSettings: vi.fn(),
  logoutUser: vi.fn(),
  deleteRequest: vi.fn(),
  requestPasswordReset: vi.fn(),
  t: (key: string) => key,
}));

vi.mock("contexts/AuthContext", () => ({
  useAuth: () => ({
    loadSettings: mocks.loadSettings,
    logoutUser: mocks.logoutUser,
    completeOAuthLogin: vi.fn(),
  }),
}));
vi.mock("services/httpClient", () => ({
  default: { delete: mocks.deleteRequest, patch: vi.fn(), post: vi.fn() },
}));
vi.mock("services/authService", () => ({
  requestPasswordReset: mocks.requestPasswordReset,
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: mocks.t }),
}));

const show = async (hasPassword: boolean) => {
  mocks.loadSettings.mockResolvedValue({
    has_password: hasPassword,
    profile: { email: "ana@example.com" },
  });
  render(
    <MemoryRouter>
      <Settings />
    </MemoryRouter>
  );
  await screen.findByText("settings.danger.deleteAccount");
};

describe("Settings password", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requestPasswordReset.mockResolvedValue({});
    mocks.deleteRequest.mockResolvedValue({});
  });

  it("offers an emailed link to accounts without a password", async () => {
    await show(false);
    expect(screen.queryByText("settings.password.current")).toBeNull();
    fireEvent.click(screen.getByText("settings.password.addSend"));
    await screen.findByText("settings.password.addSent");
    expect(mocks.requestPasswordReset).toHaveBeenCalledWith("ana@example.com");
  });

  it("lets accounts without a password delete after confirming", async () => {
    await show(false);
    fireEvent.click(screen.getByText("settings.danger.deleteAccount"));
    expect(mocks.deleteRequest).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("settings.danger.confirmDeletion"));
    await waitFor(() => expect(mocks.logoutUser).toHaveBeenCalled());
  });

  it("still asks everyone else for their password", async () => {
    await show(true);
    expect(screen.getByText("settings.password.current")).toBeTruthy();
    fireEvent.click(screen.getByText("settings.danger.deleteAccount"));
    fireEvent.click(screen.getByText("settings.danger.confirmDeletion"));
    await screen.findByText("settings.errors.deletePassword");
    expect(mocks.deleteRequest).not.toHaveBeenCalled();
  });
});
