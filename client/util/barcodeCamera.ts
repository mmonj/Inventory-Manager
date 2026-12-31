export interface IZoomRange {
  min: number;
  max: number;
  step: number;
}

// TypeScript's DOM types don't describe zoom
interface IZoomCapabilities {
  zoom?: { min: number; max: number; step?: number };
}

const DEFAULT_ZOOM_STEP = 0.1;

// How far past each side of the crosshairs is still read, as a fraction of their size
const CROSSHAIRS_MARGIN = 0.1;

export async function openRearCamera(): Promise<MediaStream> {
  // Plain values are preferences, so a camera that can't meet them is still used
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
  });
}

/** Says what went wrong and what to do about it, for an error from starting the camera. */
export function getCameraErrorMessage(error: unknown): string {
  switch ((error as Partial<Error> | null)?.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Camera access is blocked. Allow this site to use the camera in your browser's settings, then tap Start scanning. If it stays blocked, reload the page.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "No camera was found on this device.";
    case "NotReadableError":
      return "The camera can't be used right now, probably because another app is using it. Close the other app, then tap Start scanning.";
    default:
      return "The camera couldn't be started. Tap Start scanning to try again.";
  }
}

export function closeCamera(stream: MediaStream): void {
  stream.getTracks().forEach((track) => track.stop());
}

/** Returns null when the camera can't zoom. */
export function getZoomRange(track: MediaStreamTrack): IZoomRange | null {
  // Missing in older browsers
  if (!("getCapabilities" in track)) return null;

  const { zoom } = track.getCapabilities() as IZoomCapabilities;
  if (zoom === undefined || zoom.max <= zoom.min) return null;

  const hasStep = zoom.step !== undefined && zoom.step > 0;
  return { min: zoom.min, max: zoom.max, step: hasStep ? zoom.step! : DEFAULT_ZOOM_STEP };
}

export function limitZoom(zoom: number, { min, max }: IZoomRange): number {
  return Math.min(Math.max(zoom, min), max);
}

export async function applyZoom(track: MediaStreamTrack, zoom: number): Promise<void> {
  // The camera is off, so there is nothing to zoom
  if (track.readyState === "ended") return;

  try {
    await track.applyConstraints({ advanced: [{ zoom }] } as unknown as MediaTrackConstraints);
  } catch (error) {
    console.error("Failed to set the camera's zoom. ", error);
  }
}

/**
 * Copies the part of the video inside the crosshairs, plus a small margin, onto the canvas at the
 * camera's resolution. Returns false when there is no frame to copy yet.
 */
export function copyCrosshairsArea(
  video: HTMLVideoElement,
  crosshairs: HTMLElement,
  canvas: HTMLCanvasElement
): boolean {
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return false;

  const videoRect = video.getBoundingClientRect();
  const crosshairsRect = crosshairs.getBoundingClientRect();

  // The preview uses `object-fit: cover`: the video is scaled to fill it, and whatever sticks out is
  // cropped equally on both sides
  const previewScale = Math.max(
    videoRect.width / video.videoWidth,
    videoRect.height / video.videoHeight
  );
  const croppedLeft = (video.videoWidth * previewScale - videoRect.width) / 2;
  const croppedTop = (video.videoHeight * previewScale - videoRect.height) / 2;

  const marginX = crosshairsRect.width * CROSSHAIRS_MARGIN;
  const marginY = crosshairsRect.height * CROSSHAIRS_MARGIN;

  function toCameraX(pageX: number): number {
    const cameraX = Math.round((pageX - videoRect.left + croppedLeft) / previewScale);
    return Math.min(Math.max(cameraX, 0), video.videoWidth);
  }

  function toCameraY(pageY: number): number {
    const cameraY = Math.round((pageY - videoRect.top + croppedTop) / previewScale);
    return Math.min(Math.max(cameraY, 0), video.videoHeight);
  }

  const left = toCameraX(crosshairsRect.left - marginX);
  const top = toCameraY(crosshairsRect.top - marginY);
  const width = toCameraX(crosshairsRect.right + marginX) - left;
  const height = toCameraY(crosshairsRect.bottom + marginY) - top;

  // Not laid out yet. Also covers the NaN from a video without a size.
  if (!(width > 0 && height > 0)) return false;

  // Setting the size clears the canvas and reallocates it, so only do it on a change
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;

  // The reader copies the pixels back out on every read, which is slow from a GPU canvas
  const canvasContext = canvas.getContext("2d", { willReadFrequently: true });
  if (canvasContext === null) throw new Error("This browser can't draw on a canvas");
  canvasContext.drawImage(video, left, top, width, height, 0, 0, width, height);

  return true;
}
