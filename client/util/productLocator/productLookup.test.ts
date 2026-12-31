import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FetchError } from "@client/util/commonUtil";

import { THomeLocationSnapshot, TProductAtStore, createProductLookup } from "./productLookup";

const PLACED_UPC = "036000291452";
const UNPLACED_UPC = "012345678905";
const UNKNOWN_UPC = "111111111117";

function createProductAtStore(upc: string, locationNames: string[] = []): TProductAtStore {
  return {
    upc,
    name: `Card ${upc}`,
    home_locations: locationNames.map((name, index) => ({
      pk: index + 1,
      name,
      planogram: {
        name: "Inline",
        is_outdated: false,
        plano_type_info: { value: "regular", label: "Regular Planogram" },
      },
    })),
  };
}

function createSnapshot(overrides: Partial<THomeLocationSnapshot> = {}): THomeLocationSnapshot {
  return {
    taken_at_ms: 1000,
    products: [createProductAtStore(PLACED_UPC, ["A1"]), createProductAtStore(UNPLACED_UPC)],
    planograms: [{ pk: 1, name: "Inline" }],
    ...overrides,
  };
}

// Downloads are settled by hand, so a test can act while one is still on its way
interface IPendingDownload {
  resolve: (snapshot: THomeLocationSnapshot) => void;
  reject: (error: Error) => void;
}

function createScanner() {
  const downloads: IPendingDownload[] = [];
  const productLookup = createProductLookup(
    createSnapshot(),
    (signal) =>
      new Promise((resolve, reject) => {
        downloads.push({ resolve, reject });
        // As fetch does when its request is aborted
        signal.addEventListener("abort", () => reject(signal.reason as Error));
      })
  );

  return { productLookup, downloads, getLookup: () => productLookup.getState().lookup };
}

describe("submitScan", () => {
  it("has no lookup before the first scan", () => {
    expect(createScanner().getLookup()).toEqual({ status: "idle" });
  });

  it("finds a product with its home locations straight away", () => {
    const { productLookup, getLookup } = createScanner();

    productLookup.submitScan(PLACED_UPC);

    expect(getLookup()).toMatchObject({
      status: "found",
      upc: PLACED_UPC,
      product: { name: `Card ${PLACED_UPC}`, home_locations: [{ name: "A1" }] },
    });
  });

  it("finds a product that has no home location at the store", () => {
    const { productLookup, getLookup } = createScanner();

    productLookup.submitScan(UNPLACED_UPC);

    expect(getLookup()).toMatchObject({ status: "found", product: { home_locations: [] } });
  });

  it("is not found for a valid UPC that no product has", () => {
    const { productLookup, getLookup } = createScanner();

    productLookup.submitScan(UNKNOWN_UPC);

    expect(getLookup()).toMatchObject({ status: "not-found", upc: UNKNOWN_UPC });
  });

  it.each([
    ["a wrong check digit", "012345678900"],
    ["too few digits", "01234567890"],
    ["too many digits", "0123456789050"],
    ["a character that isn't a digit", "01234/678905"],
  ])("is invalid for a UPC with %s", (_description, upc) => {
    const { productLookup, getLookup } = createScanner();

    productLookup.submitScan(upc);

    expect(getLookup()).toMatchObject({ status: "invalid", upc });
  });

  it("never asks the server", () => {
    const { productLookup, downloads } = createScanner();

    productLookup.submitScan(PLACED_UPC);
    productLookup.submitScan(UNKNOWN_UPC);

    expect(downloads).toHaveLength(0);
  });
});

describe("pausing scans", () => {
  it("drops a scan made while paused, without replaying it on resume", () => {
    const { productLookup, getLookup } = createScanner();
    productLookup.submitScan(PLACED_UPC);

    productLookup.pauseScans();
    productLookup.submitScan(UNKNOWN_UPC);
    productLookup.resumeScans();

    expect(getLookup()).toMatchObject({ status: "found", upc: PLACED_UPC });

    productLookup.submitScan(UNKNOWN_UPC);

    expect(getLookup()).toMatchObject({ status: "not-found", upc: UNKNOWN_UPC });
  });
});

describe("recordSavedProduct", () => {
  it("updates the product on screen, even while scans are paused", () => {
    const { productLookup, getLookup } = createScanner();
    productLookup.submitScan(UNKNOWN_UPC);
    productLookup.pauseScans();

    productLookup.recordSavedProduct(createProductAtStore(UNKNOWN_UPC, ["B2"]));

    expect(getLookup()).toMatchObject({
      status: "found",
      product: { home_locations: [{ name: "B2" }] },
    });
  });

  it("is there for a later scan, and leaves another product on screen alone", () => {
    const { productLookup, getLookup } = createScanner();
    productLookup.submitScan(PLACED_UPC);

    productLookup.recordSavedProduct(createProductAtStore(UNPLACED_UPC, ["B2"]));
    expect(getLookup()).toMatchObject({ upc: PLACED_UPC });

    productLookup.submitScan(UNPLACED_UPC);
    expect(getLookup()).toMatchObject({ product: { home_locations: [{ name: "B2" }] } });
  });

  it("doesn't make the snapshot any newer", () => {
    const { productLookup } = createScanner();

    productLookup.recordSavedProduct(createProductAtStore(UNPLACED_UPC, ["B2"]));

    expect(productLookup.getState().takenAtMs).toBe(1000);
  });
});

describe("refreshSnapshot", () => {
  const newSnapshot = createSnapshot({
    taken_at_ms: 2000,
    products: [createProductAtStore(PLACED_UPC, ["C3"])],
    planograms: [{ pk: 2, name: "Valentine's" }],
  });

  it("keeps answering from the old snapshot until the new one arrives", async () => {
    const { productLookup, downloads, getLookup } = createScanner();

    const refresh = productLookup.refreshSnapshot();
    productLookup.submitScan(PLACED_UPC);

    expect(productLookup.getState()).toMatchObject({ isRefreshing: true, takenAtMs: 1000 });
    expect(getLookup()).toMatchObject({ product: { home_locations: [{ name: "A1" }] } });

    downloads[0].resolve(newSnapshot);
    await refresh;

    expect(productLookup.getState()).toMatchObject({
      isRefreshing: false,
      takenAtMs: 2000,
      planograms: [{ name: "Valentine's" }],
    });
    expect(getLookup()).toMatchObject({ product: { home_locations: [{ name: "C3" }] } });
  });

  it("keeps the old snapshot when it fails, and can be tried again", async () => {
    const { productLookup, downloads, getLookup } = createScanner();
    productLookup.submitScan(PLACED_UPC);

    const failedRefresh = productLookup.refreshSnapshot();
    downloads[0].reject(new FetchError(["Failed to fetch"]));
    await failedRefresh;

    expect(productLookup.getState()).toMatchObject({
      isRefreshing: false,
      takenAtMs: 1000,
      refreshErrorMessages: ["Failed to fetch"],
    });
    expect(getLookup()).toMatchObject({ product: { home_locations: [{ name: "A1" }] } });

    const retriedRefresh = productLookup.refreshSnapshot();
    expect(productLookup.getState().refreshErrorMessages).toEqual([]);
    downloads[1].resolve(newSnapshot);
    await retriedRefresh;

    expect(productLookup.getState().takenAtMs).toBe(2000);
  });

  it("keeps a product saved while the new snapshot was on its way", async () => {
    const { productLookup, downloads, getLookup } = createScanner();
    productLookup.submitScan(UNKNOWN_UPC);

    const refresh = productLookup.refreshSnapshot();
    productLookup.recordSavedProduct(createProductAtStore(UNKNOWN_UPC, ["B2"]));
    downloads[0].resolve(newSnapshot);
    await refresh;

    expect(getLookup()).toMatchObject({ product: { home_locations: [{ name: "B2" }] } });
  });

  it("replaces a product that was saved before it started", async () => {
    const { productLookup, downloads, getLookup } = createScanner();
    productLookup.recordSavedProduct(createProductAtStore(PLACED_UPC, ["A1", "B2"]));
    productLookup.submitScan(PLACED_UPC);

    const refresh = productLookup.refreshSnapshot();
    downloads[0].resolve(newSnapshot);
    await refresh;

    expect(getLookup()).toMatchObject({ product: { home_locations: [{ name: "C3" }] } });
  });

  describe("on a stalled connection", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("gives up after 30 seconds, and can be tried again", async () => {
      vi.useFakeTimers();
      const { productLookup, downloads } = createScanner();

      void productLookup.refreshSnapshot();
      await vi.advanceTimersByTimeAsync(29_000);
      expect(productLookup.getState().isRefreshing).toBe(true);

      await vi.advanceTimersByTimeAsync(1_000);
      expect(productLookup.getState()).toMatchObject({
        isRefreshing: false,
        takenAtMs: 1000,
        refreshErrorMessages: ["No reply after 30 seconds. Try again with a better signal."],
      });

      // The first refresh's time limit must not carry over to this one
      const retriedRefresh = productLookup.refreshSnapshot();
      await vi.advanceTimersByTimeAsync(29_000);
      downloads[1].resolve(newSnapshot);
      await retriedRefresh;

      expect(productLookup.getState()).toMatchObject({ takenAtMs: 2000, refreshErrorMessages: [] });
    });
  });

  it("downloads once when asked again while already refreshing", () => {
    const { productLookup, downloads } = createScanner();

    void productLookup.refreshSnapshot();
    void productLookup.refreshSnapshot();

    expect(downloads).toHaveLength(1);
  });
});

describe("automatic refresh", () => {
  const THREE_HOURS_MS = 3 * 60 * 60 * 1000;
  const newSnapshot = createSnapshot({ taken_at_ms: 1000 + THREE_HOURS_MS });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1000 + THREE_HOURS_MS);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("leaves a snapshot that isn't stale alone", () => {
    vi.setSystemTime(1000 + THREE_HOURS_MS - 1);
    const { productLookup, downloads } = createScanner();

    void productLookup.refreshStaleSnapshot();

    expect(downloads).toHaveLength(0);
  });

  it("asks for a manual refresh only once it has failed, without an error", async () => {
    const { productLookup, downloads } = createScanner();

    const refresh = productLookup.refreshStaleSnapshot();
    expect(productLookup.getState()).toMatchObject({
      isRefreshing: true,
      hasStaleRefreshFailed: false,
    });

    downloads[0].reject(new FetchError(["Failed to fetch"]));
    await refresh;

    expect(productLookup.getState()).toMatchObject({
      isRefreshing: false,
      hasStaleRefreshFailed: true,
      refreshErrorMessages: [],
    });
  });

  it("keeps asking during a retry, until one succeeds", async () => {
    const { productLookup, downloads } = createScanner();
    const failedRefresh = productLookup.refreshStaleSnapshot();
    downloads[0].reject(new FetchError(["Failed to fetch"]));
    await failedRefresh;

    const retriedRefresh = productLookup.refreshStaleSnapshot();
    expect(productLookup.getState().hasStaleRefreshFailed).toBe(true);
    downloads[1].resolve(newSnapshot);
    await retriedRefresh;

    expect(productLookup.getState()).toMatchObject({
      hasStaleRefreshFailed: false,
      takenAtMs: 1000 + THREE_HOURS_MS,
    });
  });

  it("clears a manual refresh's error when it succeeds", async () => {
    const { productLookup, downloads } = createScanner();
    const manualRefresh = productLookup.refreshSnapshot();
    downloads[0].reject(new FetchError(["Failed to fetch"]));
    await manualRefresh;

    const automaticRefresh = productLookup.refreshStaleSnapshot();
    downloads[1].resolve(newSnapshot);
    await automaticRefresh;

    expect(productLookup.getState().refreshErrorMessages).toEqual([]);
  });

  it("doesn't find a new snapshot stale when the device's clock is hours ahead", async () => {
    vi.setSystemTime(1000 + 2 * THREE_HOURS_MS);
    const { productLookup, downloads } = createScanner();
    const refresh = productLookup.refreshStaleSnapshot();
    downloads[0].resolve(createSnapshot({ taken_at_ms: 2000 }));
    await refresh;

    void productLookup.refreshStaleSnapshot();

    expect(downloads).toHaveLength(1);
  });

  it("asks for a refresh when the snapshot turned stale during a failed manual one", async () => {
    vi.setSystemTime(1000 + THREE_HOURS_MS - 1);
    const { productLookup, downloads } = createScanner();
    const manualRefresh = productLookup.refreshSnapshot();
    vi.setSystemTime(1000 + THREE_HOURS_MS);
    downloads[0].reject(new FetchError(["Failed to fetch"]));
    await manualRefresh;

    expect(productLookup.getState().hasStaleRefreshFailed).toBe(true);
  });
});

describe("subscribe", () => {
  it("notifies listeners of each change until unsubscribed", () => {
    const { productLookup, getLookup } = createScanner();
    const seenStatuses: string[] = [];
    const unsubscribe = productLookup.subscribe(() => seenStatuses.push(getLookup().status));

    productLookup.submitScan(PLACED_UPC);
    productLookup.submitScan(UNKNOWN_UPC);
    unsubscribe();
    productLookup.submitScan(PLACED_UPC);

    expect(seenStatuses).toEqual(["found", "not-found"]);
  });

  it("keeps the same state object between changes", () => {
    const { productLookup } = createScanner();

    expect(productLookup.getState()).toBe(productLookup.getState());
  });
});
