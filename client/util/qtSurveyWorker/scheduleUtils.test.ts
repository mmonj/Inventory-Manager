import { describe, expect, it } from "vitest";

import { TLatLng } from "@client/util/qtSurveyWorker/latLng";
import {
  formatDistanceFromRepHome,
  sortServiceOrdersBy,
} from "@client/util/qtSurveyWorker/scheduleUtils";
import { makeAddress, makeServiceOrder } from "@client/util/qtSurveyWorker/serviceOrderFixtures";

const REP_HOME: TLatLng = { lat: 40, lng: -74 };

// The cities are in the opposite order to the distances, so sorting by location can't pass
const NEAR_STORE = makeAddress({ SiteId: 1, City: "Yonkers", Latitude: 40.1, Longitude: -74 });
const MIDDLE_STORE = makeAddress({ SiteId: 2, City: "Mahwah", Latitude: 40, Longitude: -74.5 });
const FAR_STORE = makeAddress({ SiteId: 3, City: "Albany", Latitude: 41, Longitude: -74 });
// Qt gives non-physical visits the company HQ's coordinates, here right at the rep home
const HQ = makeAddress({
  SiteId: 4,
  City: "Aurora",
  Latitude: 40,
  Longitude: -74,
  IsPhysicalVisit: false,
});

describe("sortServiceOrdersBy Distance", () => {
  it("puts the stores nearest the rep home first", () => {
    const far = makeServiceOrder({ address: FAR_STORE });
    const near = makeServiceOrder({ address: NEAR_STORE });
    const middle = makeServiceOrder({ address: MIDDLE_STORE });

    expect(sortServiceOrdersBy([far, near, middle], "Distance", REP_HOME)).toEqual([
      near,
      middle,
      far,
    ]);
  });

  it("puts non-physical visits last, wherever their coordinates are", () => {
    const driveTime = makeServiceOrder({ address: HQ });
    const far = makeServiceOrder({ address: FAR_STORE });

    expect(sortServiceOrdersBy([driveTime, far], "Distance", REP_HOME)).toEqual([far, driveTime]);
  });

  it("keeps a store's service orders together when another store shares its coordinates", () => {
    const firstStore = makeAddress({ SiteId: 5, City: "Nyack", Latitude: 40.5, Longitude: -74 });
    const secondStore = makeAddress({ SiteId: 6, City: "Nyack", Latitude: 40.5, Longitude: -74 });
    const firstStoreA = makeServiceOrder({ address: firstStore, description: "A" });
    const secondStoreA = makeServiceOrder({ address: secondStore, description: "A" });
    const firstStoreB = makeServiceOrder({ address: firstStore, description: "B" });

    expect(
      sortServiceOrdersBy([firstStoreB, secondStoreA, firstStoreA], "Distance", REP_HOME)
    ).toEqual([firstStoreA, firstStoreB, secondStoreA]);
  });

  it("falls back to location without a rep home", () => {
    const near = makeServiceOrder({ address: NEAR_STORE });
    const far = makeServiceOrder({ address: FAR_STORE });

    expect(sortServiceOrdersBy([near, far], "Distance", null)).toEqual([far, near]);
  });
});

describe("formatDistanceFromRepHome", () => {
  it("gives the straight-line distance in miles", () => {
    // one degree of latitude is about 69.1 miles
    expect(formatDistanceFromRepHome(makeServiceOrder({ address: FAR_STORE }), REP_HOME)).toBe(
      "69.1 mi from home"
    );
  });

  it("gives nothing for a non-physical visit", () => {
    expect(formatDistanceFromRepHome(makeServiceOrder({ address: HQ }), REP_HOME)).toBeNull();
  });
});
