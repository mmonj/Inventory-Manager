// @vitest-environment jsdom
import React from "react";

import { Context, interfaces } from "@reactivated";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SameNameCarryoverModal } from "@client/components/productLocator/SameNameCarryoverModal";

type TPreviewGroup = interfaces.ISameNameCarryoverPreview["groups"][number];

function previewGroup(name: string, firstProductId: number): TPreviewGroup {
  return {
    name,
    members: [
      { product: { pk: firstProductId, upc: "012345678905" }, gains: [] },
      {
        product: { pk: firstProductId + 1, upc: "036000291452" },
        gains: [
          {
            home_location: {
              pk: firstProductId + 100,
              name: "A1",
              planogram: { pk: 1, name: "Inline", store: { name: "T1000" } },
            },
            has_pending_update: false,
          },
        ],
      },
    ],
  };
}

const fetchStub = vi.fn();
const applyCarryover = vi.fn();

beforeEach(() => {
  fetchStub.mockImplementation(() =>
    Promise.resolve(
      new Response(
        JSON.stringify({ groups: [previewGroup("Cat Box", 10), previewGroup("Dog Box", 20)] }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    )
  );
  vi.stubGlobal("fetch", fetchStub);

  const contextValue = { csrf_token: "test-csrf-token" } as unknown as React.ContextType<
    typeof Context
  >;
  render(
    <Context.Provider value={contextValue}>
      <SameNameCarryoverModal onHide={vi.fn()} applyCarryover={applyCarryover} />
    </Context.Provider>
  );
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

function chooseDate(createdSince: string) {
  fireEvent.change(screen.getByLabelText("Products created on or after"), {
    target: { value: createdSince },
  });
}

async function previewSince(createdSince: string) {
  chooseDate(createdSince);
  fireEvent.click(screen.getByRole("button", { name: "Preview" }));
  await screen.findByLabelText("Cat Box");
}

describe("SameNameCarryoverModal", () => {
  it("sends only the checked groups, as they were previewed", async () => {
    applyCarryover.mockResolvedValue({ num_products_changed: 1, num_home_locations_gained: 1 });
    await previewSince("2025-07-19");

    fireEvent.click(screen.getByLabelText("Dog Box"));
    fireEvent.click(screen.getByRole("button", { name: "Apply to 1 product name" }));

    expect(applyCarryover).toHaveBeenCalledWith({
      created_since: "2025-07-19",
      groups: [
        {
          members: [
            { product_id: 10, home_location_ids: [] },
            { product_id: 11, home_location_ids: [110] },
          ],
        },
      ],
    });
    await screen.findByRole("button", { name: "Apply to 1 product name" });
  });

  it("clears the preview when the date changes", async () => {
    await previewSince("2025-07-19");

    chooseDate("2025-07-20");

    expect(screen.queryByLabelText("Cat Box")).toBeNull();
  });

  it("drops the preview when applying is refused, and the error once the date changes", async () => {
    applyCarryover.mockRejectedValue(new Error("Preview again before applying."));
    await previewSince("2025-07-19");

    fireEvent.click(screen.getByRole("button", { name: "Apply to 2 product names" }));
    await screen.findByText("Preview again before applying.");
    expect(screen.queryByLabelText("Cat Box")).toBeNull();

    await previewSince("2025-07-19");
    expect(screen.queryByText("Preview again before applying.")).toBeNull();

    chooseDate("2025-07-20");
    expect(screen.queryByText("Preview again before applying.")).toBeNull();
  });
});
