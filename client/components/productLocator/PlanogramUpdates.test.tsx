// @vitest-environment jsdom
import React from "react";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Context, templates } from "@reactivated";

import { Template } from "@client/templates/ProductLocatorPlanogramUpdates";

type TContextValue = React.ContextType<typeof Context>;

// The navbar needs server data that has no bearing on the updates
vi.mock("@client/components/Layout", () => ({
  Layout: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@client/components/productLocator/NavigationBar", () => ({ NavigationBar: () => null }));

function buildPendingUpdate(pk: number, label: string) {
  const product = { upc: "111111111111", name: "Dog Birthday" };
  return {
    pk,
    label,
    status: "pending",
    planogram: { name: `${label} planogram`, store: null },
    old_plano: { A1: [product] },
    new_plano: { B3: product },
  };
}

function renderPlanogramUpdates() {
  const templateProps = {
    planogram_updates: [buildPendingUpdate(1, "Spring"), buildPendingUpdate(2, "Summer")],
  } as unknown as templates.ProductLocatorPlanogramUpdates;

  return render(
    <Context.Provider value={{ csrf_token: "token" } as unknown as TContextValue}>
      <Template {...templateProps} />
    </Context.Provider>
  );
}

function isLeavePromptRequested(): boolean {
  const beforeUnloadEvent = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(beforeUnloadEvent);
  return beforeUnloadEvent.defaultPrevented;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Planogram Updates' leave prompt", () => {
  it("is requested for as long as the page is open", () => {
    const { unmount } = renderPlanogramUpdates();
    expect(isLeavePromptRequested()).toBe(true);

    unmount();
    expect(isLeavePromptRequested()).toBe(false);
  });
});

describe("Selecting a planogram update with a checked move step", () => {
  function getUpdateButton(label: string) {
    return screen.getByRole("button", { name: new RegExp(`${label} planogram`) });
  }

  function getStepButton() {
    return screen.getByRole("button", { name: /A1 → B3/ });
  }

  function isStepChecked(): boolean {
    return getStepButton().querySelector(".text-decoration-line-through") !== null;
  }

  function selectSpringAndCheckItsStep(isSwitchConfirmed: boolean) {
    const confirm = vi.fn(() => isSwitchConfirmed);
    vi.stubGlobal("confirm", confirm);
    renderPlanogramUpdates();
    fireEvent.click(getUpdateButton("Spring"));
    fireEvent.click(getStepButton());
    expect(isStepChecked()).toBe(true);
    return confirm;
  }

  it("keeps the check when the same update is tapped again", () => {
    const confirm = selectSpringAndCheckItsStep(true);

    fireEvent.click(getUpdateButton("Spring"));

    expect(isStepChecked()).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("stays on the current update when switching is declined", () => {
    const confirm = selectSpringAndCheckItsStep(false);

    fireEvent.click(getUpdateButton("Summer"));

    expect(confirm).toHaveBeenCalledOnce();
    expect(getUpdateButton("Spring").classList).toContain("active");
    expect(isStepChecked()).toBe(true);
  });

  it("switches with nothing checked when switching is confirmed", () => {
    selectSpringAndCheckItsStep(true);

    fireEvent.click(getUpdateButton("Summer"));

    expect(getUpdateButton("Summer").classList).toContain("active");
    expect(isStepChecked()).toBe(false);
  });

  it("switches without asking once the step is unchecked again", () => {
    const confirm = selectSpringAndCheckItsStep(false);
    fireEvent.click(getStepButton());

    fireEvent.click(getUpdateButton("Summer"));

    expect(confirm).not.toHaveBeenCalled();
    expect(getUpdateButton("Summer").classList).toContain("active");
  });
});
