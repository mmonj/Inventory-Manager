/** A point on the map, in degrees. */
export interface TLatLng {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_KM = 6371;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** The straight-line (great-circle) distance between two points, in kilometres. */
export function getDistanceKm(from: TLatLng, to: TLatLng): number {
  const latDelta = toRadians(to.lat - from.lat);
  const lngDelta = toRadians(to.lng - from.lng);
  const haversine =
    Math.sin(latDelta / 2) ** 2 +
    Math.cos(toRadians(from.lat)) * Math.cos(toRadians(to.lat)) * Math.sin(lngDelta / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(haversine));
}

/** The items with the smallest distance first. Ones without a distance go last, in order. */
export function sortByDistance<TItem>(
  items: TItem[],
  getItemDistanceKm: (item: TItem) => number | null
): TItem[] {
  return (
    items
      .map((item) => ({ item, distanceKm: getItemDistanceKm(item) ?? Infinity }))
      // Infinity - Infinity is NaN, so two items without a distance compare equal
      .sort((a, b) => a.distanceKm - b.distanceKm || 0)
      .map(({ item }) => item)
  );
}
