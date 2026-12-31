// @vitest-environment jsdom
import React from "react";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Context, templates } from "@reactivated";

import { Template } from "@client/templates/StockTrackerScanner";
import { saveScannerSettings } from "@client/util/scannerSettings";
import { installFakeCamera, seeUpc } from "@client/util/testing/fakeBarcodeCamera";

type TContextValue = React.ContextType<typeof Context>;

const FIRST_UPC = "012345678905";
const SECOND_UPC = "036000291452";

vi.mock("barcode-detector/ponyfill", () => import("@client/util/testing/fakeBarcodeCamera"));

// The navbar and store picker need server data that has no bearing on the scanned list
vi.mock("@client/components/Layout", () => ({
  Layout: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@client/components/stockTracker/NavigationBar", () => ({ NavigationBar: () => null }));
vi.mock("@client/components/StoreSelector", () => ({
  FieldRepStoreSelector: (props: { handleStoreSubmission: (storePk: string) => void }) => (
    <button onClick={() => props.handleStoreSubmission("1")}>Pick store</button>
  ),
}));

function replyToScan(_url: string, init: RequestInit) {
  const { upc } = JSON.parse(init.body as string) as { upc: string };
  const productAddition = {
    id: Number(upc),
    product: { upc, name: `Card ${upc}`, parent_company: {} },
  };
  return Promise.resolve(new Response(JSON.stringify(productAddition)));
}

beforeEach(() => {
  // So that a single read is a scan
  saveScannerSettings({ isDoubleCheckOn: false });
  installFakeCamera();
  vi.stubGlobal("fetch", vi.fn(replyToScan));
  vi.stubGlobal(
    "Audio",
    class {
      play = () => Promise.resolve();
    }
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("moves a re-scanned product to the top of the list instead of listing it twice", async () => {
  const templateProps = {
    field_reps: [{ pk: 1, name: "Rep", stores: [{ pk: 1, name: "Store" }] }],
  } as unknown as templates.StockTrackerScanner;
  render(
    <Context.Provider value={{ STATIC_URL: "/static/" } as unknown as TContextValue}>
      <Template {...templateProps} />
    </Context.Provider>
  );
  fireEvent.click(screen.getByRole("button", { name: "Pick store" }));

  for (const upc of [FIRST_UPC, SECOND_UPC, FIRST_UPC]) {
    await act(async () => {
      await seeUpc(upc);
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }

  const listedUpcs = screen.getAllByText(/^\d{12}$/).map((element) => element.textContent);
  expect(listedUpcs).toEqual([FIRST_UPC, SECOND_UPC]);
});
