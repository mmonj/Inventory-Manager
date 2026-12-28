import { interfaces } from "@reactivated";

import { TLatLng, getDistanceKm, sortByDistance } from "@client/util/qtSurveyWorker/latLng";

export type TSchedule = NonNullable<interfaces.QtViewRepDetail["rep_sync_data"]["schedule"]>;
export type TServiceOrder = TSchedule["ServiceOrders"][number];
type TServiceOrderOutcome = interfaces.QtScheduleChangeReport["outcomes"][number];

const SUNDAY_DAY_OF_WEEK = 0;

/** Qt never schedules service orders on a Sunday. */
export function isSunday(date: Date): boolean {
  return date.getDay() === SUNDAY_DAY_OF_WEEK;
}

const PROBLEM_OUTCOME_LABELS: Partial<Record<TServiceOrderOutcome["outcome"], string>> = {
  restored: "put back on its original date",
  rejected: "refused by Qt",
  failed: "couldn't reach Qt",
  skipped: "not attempted",
  not_placed: "didn't fit",
};

/**
 * Describes every service order an auto-schedule, date swap or bulk unschedule didn't change
 * as asked, or null if all of them were.
 */
export function describeScheduleChangeProblems(
  report: interfaces.QtScheduleChangeReport
): string | null {
  const problemLines = report.outcomes.flatMap((outcome) => {
    const label = PROBLEM_OUTCOME_LABELS[outcome.outcome];
    if (label === undefined) {
      return [];
    }
    return [
      `SO ${outcome.service_order_id}: ${label}${outcome.message ? ` (${outcome.message})` : ""}`,
    ];
  });

  if (!report.aborted_early && problemLines.length === 0) {
    return null;
  }

  return [
    ...(report.aborted_early
      ? ["Stopped early after too many failures in a row to reach Qt."]
      : []),
    ...(problemLines.length > 0
      ? [`${problemLines.length} service order(s) weren't changed as asked:`, ...problemLines]
      : []),
  ].join("\n");
}

export const UNSCHEDULED_ORDER_BY_OPTIONS = [
  "Location",
  "Start Date",
  "Due Date",
  "Distance",
] as const;
export type TUnscheduledOrderBy = (typeof UNSCHEDULED_ORDER_BY_OPTIONS)[number];

/** Formats a job duration in minutes as e.g. "45 min" or "1.5 hrs". */
export function formatJobTime(minutes: number): string {
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = (minutes / 60).toFixed(1);
  return `${hours} hr${parseFloat(hours) !== 1 ? "s" : ""}`;
}

/** Formats an ISO date pair as a short range, e.g. "Jul 29 - Aug 8". */
export function formatDateRange(start: string, end: string): string {
  const options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };
  const startDate = new Date(start).toLocaleDateString(undefined, options);
  const endDate = new Date(end).toLocaleDateString(undefined, options);
  return `${startDate} - ${endDate}`;
}

/** Formats hours as an integer when whole, otherwise to 2 decimal places (e.g. 3 or 3.25). */
export function formatTotalHours(hours: number): string {
  return Number.isInteger(hours) ? `${hours}` : hours.toFixed(2);
}

/** Formats a Date as a "YYYY-MM-DD" key, e.g. for grouping/lookup by calendar day. */
export function toDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Formats a Date as "M/D", e.g. "7/29". */
/** A store's Last Seen, as shown on its card and popup. */
export function formatLastSeen(lastSeen: string | null): string {
  return lastSeen === null ? "Never" : new Date(lastSeen).toLocaleDateString();
}

export function formatShortDate(date: Date): string {
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

/** Formats a Date as "Wed, 07/29" for display in headers. */
export function formatWeekdayShortDate(date: Date): string {
  const weekday = date.toLocaleDateString("en-US", { weekday: "short" });
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${weekday}, ${month}/${day}`;
}

/** Formats a service order's scheduling window as a short date range, e.g. "7/29 - 8/8". */
export function formatWindow(so: TServiceOrder): string {
  const start = formatShortDate(new Date(so.DateScheduleRangeStart));
  const end = formatShortDate(new Date(so.DateScheduleRangeEnd));
  return `${start} - ${end}`;
}

/**
 * Builds a string sort key that clusters service orders by store location
 * (physical-visit flag, then city, then lat/lng, then site id), so adjacent list items
 * belong to the same store. Job description and range-end are appended only
 * to break ties within a store.
 */
export function getStoreGroupKey(so: TServiceOrder): string {
  return `Physical Visit: ${so.Address.IsPhysicalVisit.toString()} ${so.Address.City} ${
    so.Address.Latitude
  } ${so.Address.Longitude} ${so.Address.SiteId} ${so.ServiceOrderDescription} ${so.DateScheduleRangeEnd}`;
}

/** Builds the text a service order is matched against for the Unscheduled SOs search box. */
export function getServiceOrderSearchKey(so: TServiceOrder): string {
  return `${so.Address.StoreName} ${so.ServiceOrderDescription} ${so.Address.StreetAddress} ${so.Address.City} ${so.Address.State} ${so.Address.PostalCode}`;
}

/**
 * Whether a prebuilt search key matches a search query: the query is split on whitespace,
 * and every resulting word must appear as a substring somewhere in the search key (in any
 * order, case-insensitively) - not matched as a whole word. `searchKey` should already
 * concatenate whatever fields the caller wants to match against (e.g. description, address).
 */
export function matchesSearch(searchKey: string, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return true;
  }

  const lowerSearchKey = searchKey.toLowerCase();
  return words.every((word) => lowerSearchKey.includes(word));
}

/** Sorts service orders so entries at the same store are grouped adjacently. */
export function groupByStore(serviceOrders: TServiceOrder[]): TServiceOrder[] {
  return [...serviceOrders].sort((a, b) => getStoreGroupKey(a).localeCompare(getStoreGroupKey(b)));
}

/** Sort key for "Start Date" ordering: range-start date first, store location as tiebreaker. */
function getStartDateSortKey(so: TServiceOrder): string {
  return `${so.DateScheduleRangeStart} ${getStoreGroupKey(so)}`;
}

/** Sort key for "Due Date" ordering: range-end date first, store location as tiebreaker. */
function getDueDateSortKey(so: TServiceOrder): string {
  return `${so.DateScheduleRangeEnd} ${getStoreGroupKey(so)}`;
}

const MILES_PER_KM = 0.621371;

/**
 * The straight-line distance from the rep home to a service order's store, or null for a
 * non-physical visit, whose coordinates are the company HQ's.
 */
function getDistanceFromRepHomeKm(so: TServiceOrder, repHome: TLatLng): number | null {
  if (!so.Address.IsPhysicalVisit) {
    return null;
  }
  return getDistanceKm(repHome, { lat: so.Address.Latitude, lng: so.Address.Longitude });
}

/** Formats how far a service order's store is from the rep home, e.g. "4.2 mi from home". */
export function formatDistanceFromRepHome(so: TServiceOrder, repHome: TLatLng): string | null {
  const distanceKm = getDistanceFromRepHomeKm(so, repHome);
  return distanceKm === null ? null : `${(distanceKm * MILES_PER_KM).toFixed(1)} mi from home`;
}

/** Sorts the stores nearest the rep home first, and non-physical visits last. */
function sortByDistanceFromRepHome(
  serviceOrders: TServiceOrder[],
  repHome: TLatLng
): TServiceOrder[] {
  // Grouped by store first, so equally far stores don't mix their service orders
  return sortByDistance(groupByStore(serviceOrders), (so) => getDistanceFromRepHomeKm(so, repHome));
}

/**
 * Sorts service orders per the selected "Order By" option. Every option falls back to
 * store-location grouping to break ties, and so does Distance when there's no rep home to
 * measure from.
 */
export function sortServiceOrdersBy(
  serviceOrders: TServiceOrder[],
  orderBy: TUnscheduledOrderBy,
  repHome: TLatLng | null
): TServiceOrder[] {
  if (orderBy === "Distance") {
    return repHome === null
      ? groupByStore(serviceOrders)
      : sortByDistanceFromRepHome(serviceOrders, repHome);
  }

  const sortKeyGettersByOrder: Record<
    Exclude<TUnscheduledOrderBy, "Distance">,
    (so: TServiceOrder) => string
  > = {
    Location: getStoreGroupKey,
    "Start Date": getStartDateSortKey,
    "Due Date": getDueDateSortKey,
  };
  const getSortKey = sortKeyGettersByOrder[orderBy];

  return [...serviceOrders].sort((a, b) => getSortKey(a).localeCompare(getSortKey(b)));
}

/**
 * Moves one or more service orders (by id) to a new DateScheduled within a
 * TSchedule, leaving every other order untouched. `date` may be a calendar
 * Date (converted to a date-key + midnight timestamp) or the schedule's own
 * UnscheduledDate string, for moving orders back to the unscheduled pool.
 *
 * Returns a new TSchedule, or the input unchanged if `schedule` is null - so
 * callers can pass this straight to a setState updater regardless of whether
 * a schedule has loaded yet.
 */
export function withServiceOrdersRescheduled<T extends TSchedule | null>(
  schedule: T,
  serviceOrderIds: Iterable<number>,
  date: Date | string
): T {
  if (schedule === null) {
    return schedule;
  }

  const dateScheduled = typeof date === "string" ? date : `${toDateKey(date)}T00:00:00`;
  const idsToMove = new Set(serviceOrderIds);

  return {
    ...schedule,
    ServiceOrders: schedule.ServiceOrders.map((so) =>
      idsToMove.has(so.ServiceOrderId) ? { ...so, DateScheduled: dateScheduled } : so
    ),
  };
}
