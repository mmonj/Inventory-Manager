import { interfaces } from "@reactivated";

import { FetchError, getErrorMessages } from "@client/util/commonUtil";
import { getUpcProblem } from "@client/util/productLocator/upcUtil";

const REFRESH_TIME_LIMIT_SECONDS = 60;

export type THomeLocationSnapshot = interfaces.IHomeLocationSnapshot["snapshot"];
export type TProductAtStore = THomeLocationSnapshot["products"][number];

export type TProductLookup =
  | { status: "idle" }
  | { status: "found"; upc: string; product: TProductAtStore }
  | { status: "not-found"; upc: string; errorMessage: string }
  | { status: "invalid"; upc: string; errorMessage: string };

export type TAssignableProductLookup = Extract<TProductLookup, { status: "found" | "not-found" }>;

interface IProductLookupState {
  lookup: TProductLookup;
  takenAtMs: number;
  planograms: THomeLocationSnapshot["planograms"];
  isRefreshing: boolean;
  refreshErrorMessages: string[];
}

function mapByUpc(products: TProductAtStore[]): Map<string, TProductAtStore> {
  return new Map(products.map((product) => [product.upc, product]));
}

/** The lookup settled whether the Product exists, so a Home Location Assignment can start from it. */
export function isAssignableLookup(lookup: TProductLookup): lookup is TAssignableProductLookup {
  return lookup.status === "found" || lookup.status === "not-found";
}

/**
 * Resolves scanned UPCs from a Home Location Snapshot, so scanning works without signal. The server
 * is only asked when the rep refreshes the snapshot. `downloadSnapshot` rejects when that fails, or
 * when its signal aborts it for taking too long.
 */
export function createProductLookup(
  openingSnapshot: THomeLocationSnapshot,
  downloadSnapshot: (signal: AbortSignal) => Promise<THomeLocationSnapshot>
) {
  let productsByUpc = mapByUpc(openingSnapshot.products);
  // A snapshot on its way may have been taken before these were saved
  let productsSavedDuringRefresh: TProductAtStore[] = [];
  let areScansPaused = false;
  let state: IProductLookupState = {
    lookup: { status: "idle" },
    takenAtMs: openingSnapshot.taken_at_ms,
    planograms: openingSnapshot.planograms,
    isRefreshing: false,
    refreshErrorMessages: [],
  };
  const listeners = new Set<() => void>();

  function updateState(changes: Partial<IProductLookupState>): void {
    state = { ...state, ...changes };
    listeners.forEach((listener) => listener());
  }

  function lookUp(upc: string): TProductLookup {
    const upcProblem = getUpcProblem(upc);
    if (upcProblem !== null) {
      return { status: "invalid", upc, errorMessage: upcProblem };
    }

    const product = productsByUpc.get(upc);
    return product === undefined
      ? { status: "not-found", upc, errorMessage: `Product with UPC ${upc} not found` }
      : { status: "found", upc, product };
  }

  function repeatLookup(): TProductLookup {
    return state.lookup.status === "idle" ? state.lookup : lookUp(state.lookup.upc);
  }

  return {
    getState: (): IProductLookupState => state,
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** Looks up a scanned UPC. A scan made while paused is dropped, not queued. */
    submitScan: (upc: string): void => {
      if (!areScansPaused) {
        updateState({ lookup: lookUp(upc) });
      }
    },
    pauseScans: (): void => {
      areScansPaused = true;
    },
    resumeScans: (): void => {
      areScansPaused = false;
    },
    /** Puts a Product the server just saved into the snapshot, without making the snapshot newer. */
    recordSavedProduct: (product: TProductAtStore): void => {
      productsByUpc.set(product.upc, product);
      if (state.isRefreshing) {
        productsSavedDuringRefresh.push(product);
      }
      updateState({ lookup: repeatLookup() });
    },
    /** Replaces the snapshot once a new one has fully arrived. A failure keeps the current one. */
    refreshSnapshot: async (): Promise<void> => {
      if (state.isRefreshing) return;

      productsSavedDuringRefresh = [];
      updateState({ isRefreshing: true, refreshErrorMessages: [] });

      const abortController = new AbortController();
      const timeLimitTimer = setTimeout(() => {
        abortController.abort(
          new FetchError([
            `No reply after ${REFRESH_TIME_LIMIT_SECONDS} seconds. Try again with a better signal.`,
          ])
        );
      }, REFRESH_TIME_LIMIT_SECONDS * 1000);

      try {
        const newSnapshot = await downloadSnapshot(abortController.signal);
        productsByUpc = mapByUpc([...newSnapshot.products, ...productsSavedDuringRefresh]);
        updateState({
          lookup: repeatLookup(),
          takenAtMs: newSnapshot.taken_at_ms,
          planograms: newSnapshot.planograms,
          isRefreshing: false,
        });
      } catch (error) {
        updateState({
          isRefreshing: false,
          refreshErrorMessages: getErrorMessages(error as Error),
        });
      } finally {
        clearTimeout(timeLimitTimer);
      }
    },
  };
}
