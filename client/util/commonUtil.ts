import { SurveyWorkerQtraxWebsiteTypedefsAddress } from "@reactivated";

import { ApiPromise, ApiResponse, IHttpError, TNotFoundErrorList } from "@client/types";

// Parses an error response body into a list. try/catch
// around .json() since the body may not always be JSON
export async function getErrorList(
  errorResp: ApiResponse<IHttpError | TNotFoundErrorList>
): Promise<string[]> {
  try {
    const data = await errorResp.json();
    return Array.isArray(data) ? data : [data.detail];
  } catch {
    return ["Unexpected error occurred"];
  }
}

/**
 * The messages to show for a failed request: the error list of a non-2xx response, or the message
 * of an error thrown along the way (e.g. a network failure).
 */
export async function getFailureMessages(
  failure: ApiResponse<IHttpError | TNotFoundErrorList> | Error
): Promise<string[]> {
  return failure instanceof Error ? [failure.message] : getErrorList(failure);
}

export function areSetsEqual<T>(a: Set<T>, b: Set<T>): boolean {
  const result = a.size === b.size && [...a].every((value) => b.has(value));
  if (result) {
    console.log(Array.from(a), "==", Array.from(b));
  }
  return result;
}

export function extractCoordinates(coordinates: string) {
  const [longitude, latitude] = coordinates.split(",").map((coord) => parseFloat(coord.trim()));
  return [longitude, latitude] as const;
}

export function setSessionStorageTimeLoaded(keyName: string) {
  sessionStorage.setItem(keyName, Date.now().toString());
}

export function isSessionLong(keyName: string, hoursThreshold: number): boolean {
  const timeLoadedMs = sessionStorage.getItem(keyName);
  if (timeLoadedMs === null) {
    return false;
  }

  return Date.now() - parseInt(timeLoadedMs) > hoursThreshold * 1000 * 60 * 60;
}

export function initSessionTimeTracker(keyName: string, hoursThreshold: number) {
  setSessionStorageTimeLoaded(keyName);
  function handleVisibilityChange() {
    if (document.visibilityState === "visible" && isSessionLong(keyName, hoursThreshold)) {
      location.reload();
    }
  }
  const eventName = "visibilitychange";
  document.addEventListener(eventName, handleVisibilityChange);

  return [eventName, handleVisibilityChange] as const;
}

export function isGreaterThanXHoursAgo(inputTimeMs: number, hours: number): boolean {
  const timeDifferenceMs = Date.now() - inputTimeMs;
  const hoursInMilliseconds = hours * 60 * 60 * 1000;

  return timeDifferenceMs > hoursInMilliseconds;
}

export function trimStr(str: string, charToTrim: string) {
  let start = 0,
    end = str.length;

  while (start < end && str[start] === charToTrim) {
    ++start;
  }

  while (end > start && str[end - 1] === charToTrim) {
    --end;
  }

  return start > 0 || end < str.length ? str.substring(start, end) : str;
}

export function buildUrlFromFormData(basePath: string, formData: FormData) {
  const url = new URL(basePath, window.location.origin);
  url.search = new URLSearchParams([...formData.entries()] as [string, string][]).toString();
  return url.toString();
}

/**
 * Formats estimated time in hours to a human-readable string.
 * If less than 1 hour, returns minutes; otherwise, returns hours and minutes.
 */
export function getFormattedEstimatedTime(estimatedtimeHours: number): string {
  if (estimatedtimeHours < 1) {
    return `${Math.floor(estimatedtimeHours * 60)} min`;
  } else {
    const hours = Math.floor(estimatedtimeHours);
    const minutes = Math.round((estimatedtimeHours - hours) * 60);
    if (minutes <= 2) {
      return `${hours} hr`;
    }

    return `${hours} hr ${minutes} min`;
  }
}

export function titleCase(text: string): string {
  return text
    .toLowerCase()
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function reformatServiceOrderDescription(description: string): string {
  const regex = / *(C&s)? *(\dx )?C\d+b? *$/i;

  return titleCase(description.replace(regex, "")).trim();
}

export function encodeQtAddress(address: SurveyWorkerQtraxWebsiteTypedefsAddress) {
  return encodeURIComponent(
    `${address.StreetAddress} ${address.City} ${address.State} ${address.PostalCode}`
  );
}

/** Thrown by `fetchJsonOrThrow`, carrying the same messages `useFetch` would show. */
export class FetchError extends Error {
  messages: string[];

  constructor(messages: string[]) {
    super(messages.join("\n"));
    this.name = "FetchError";
    this.messages = messages;
  }
}

/** The messages to show for a TanStack Query error, or none when there isn't one. */
export function getErrorMessages(error: Error | null): string[] {
  if (error === null) {
    return [];
  }
  return error instanceof FetchError ? error.messages : [error.message];
}

/**
 * For TanStack Query's `queryFn`/`mutationFn`: resolves with the parsed body of a 2xx response,
 * and throws a `FetchError` for anything else (non-2xx or a network failure).
 */
export async function fetchJsonOrThrow<T>(responsePromise: ApiPromise<T>): Promise<T> {
  let response: ApiResponse<T>;
  try {
    response = await responsePromise;
  } catch (error) {
    throw new FetchError(await getFailureMessages(error as Error));
  }

  if (!response.ok) {
    throw new FetchError(
      await getFailureMessages(response as ApiResponse<IHttpError | TNotFoundErrorList>)
    );
  }

  return response.json();
}

/** A ready-made `BodyInit` that `fetch` takes as is, as opposed to a typed body to send as JSON. */
function isBodyInit(payloadBody: unknown): payloadBody is BodyInit {
  return (
    typeof payloadBody === "string" ||
    payloadBody instanceof Blob ||
    payloadBody instanceof FormData ||
    payloadBody instanceof URLSearchParams ||
    payloadBody instanceof ArrayBuffer ||
    ArrayBuffer.isView(payloadBody) ||
    (typeof ReadableStream !== "undefined" && payloadBody instanceof ReadableStream)
  );
}

/** A request type to send as JSON: any object type that isn't a ready-made `BodyInit`. */
type JsonBody<TBody> = TBody extends BodyInit ? never : TBody;

export function fetchByReactivated<T>(
  url: string,
  csrfToken: string,
  method: string,
  payloadBody?: BodyInit,
  contentType?: string,
  signal?: AbortSignal
): ApiPromise<T>;
/** Sends `body` as JSON, so its type is checked against the request type given as `TBody`. */
export function fetchByReactivated<TResponse, TBody extends object>(
  url: string,
  csrfToken: string,
  method: string,
  body: JsonBody<TBody>
): ApiPromise<TResponse>;
export function fetchByReactivated<T>(
  url: string,
  csrfToken: string,
  method: string,
  payloadBody: BodyInit | object | undefined = undefined,
  contentType = "application/json",
  signal?: AbortSignal
): ApiPromise<T> {
  const headers = {
    Accept: "application/json",
    "X-CSRFToken": csrfToken,
    "Content-Type": contentType,
  };

  return fetch(url, {
    method: method,
    body:
      payloadBody === undefined || isBodyInit(payloadBody)
        ? payloadBody
        : JSON.stringify(payloadBody),
    headers: headers,
    signal,
  });
}
