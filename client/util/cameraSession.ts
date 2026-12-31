import { closeCamera, openRearCamera } from "@client/util/barcodeCamera";

// iPhones mute the camera while the page is hidden. They usually unmute it on return, but not always.
const MUTED_CAMERA_WAIT_MS = 2000;

// Long enough for a camera that's working, short enough that scanning isn't held up otherwise
const NEW_FRAME_WAIT_MS = 500;

interface ICameraSessionOptions {
  video: HTMLVideoElement;
  /**
   * The video shows what the camera sees now, not an old frame. Called on every start, after
   * `unfreeze`, and when the page is visible again: the browser may have reset the zoom.
   */
  onPlaying: (track: MediaStreamTrack) => void;
  /** The video may show an old frame from here until the next `onPlaying`. */
  onPageHidden: () => void;
  /** The session is over by then. `wasPlaying` tells a failed restart from a failed first start. */
  onFailure: (error: unknown, wasPlaying: boolean) => void;
}

export interface ICameraSession {
  /**
   * Holds the picture still but leaves the camera on. Nothing plays the video or restarts the camera
   * until `unfreeze`, not even a return to the page.
   */
  freeze: () => void;
  /** `onPlaying` is called once the video shows what the camera sees again. */
  unfreeze: () => void;
  /** Turns the camera off. */
  end: () => void;
}

/** Also resolves when no new frame arrives in time, or when the browser can't report one. */
function waitForNewFrame(video: HTMLVideoElement): Promise<void> {
  // Missing in older browsers
  if (!("requestVideoFrameCallback" in video)) return Promise.resolve();

  return new Promise((resolve) => {
    const timeoutId = window.setTimeout(resolve, NEW_FRAME_WAIT_MS);
    video.requestVideoFrameCallback(() => {
      window.clearTimeout(timeoutId);
      resolve();
    });
  });
}

/**
 * Shows the rear camera in the video, and gets it going again after the page was hidden. A phone that
 * is locked or switched to another app may pause the video, or mute or end the camera.
 */
export function startCameraSession({
  video,
  onPlaying,
  onPageHidden,
  onFailure,
}: ICameraSessionOptions): ICameraSession {
  let hasEnded = false;
  let hasPlayed = false;
  let isOpening = false;
  let isFrozen = false;
  let stream: MediaStream | null = null;
  let latestPlayNumber = 0;
  let mutedTimeoutId: number | undefined;

  // Functions, since TypeScript doesn't expect these to change during an await
  function isOver(): boolean {
    return hasEnded;
  }

  function isPageHidden(): boolean {
    return document.visibilityState === "hidden";
  }

  /** Whether the camera is left alone until the return to the page, or until `unfreeze`. */
  function isOnHold(): boolean {
    return isFrozen || isPageHidden();
  }

  function turnCameraOff(): void {
    window.clearTimeout(mutedTimeoutId);
    if (stream !== null) closeCamera(stream);
    stream = null;
    video.srcObject = null;
  }

  function endSession(): void {
    hasEnded = true;
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    turnCameraOff();
  }

  function handleFailure(error: unknown): void {
    turnCameraOff();
    // Failing is expected while the page is hidden, and doesn't matter yet while frozen. The end of
    // the hold starts the camera again.
    if (isOnHold()) return;

    endSession();
    onFailure(error, hasPlayed);
  }

  async function startCamera(): Promise<void> {
    // Turned off first, since iPhones mute one camera stream when another one is opened
    turnCameraOff();
    isOpening = true;

    let openedStream: MediaStream;
    try {
      openedStream = await openRearCamera();
    } catch (error) {
      if (!isOver()) handleFailure(error);
      return;
    } finally {
      isOpening = false;
    }

    // The scanner may have closed or frozen while the camera was opening
    if (isOver() || isFrozen) {
      closeCamera(openedStream);
      return;
    }

    stream = openedStream;
    video.srcObject = openedStream;

    const [track] = openedStream.getVideoTracks();
    track.addEventListener("ended", () => {
      if (stream === openedStream && !isOnHold()) void startCamera();
    });
    track.addEventListener("unmute", () => {
      if (stream === openedStream && !isOnHold()) void playVideo(track, handleFailure);
    });

    await playVideo(track, handleFailure);
  }

  async function playVideo(
    track: MediaStreamTrack,
    handlePlayFailure: (error: unknown) => void
  ): Promise<void> {
    const playNumber = ++latestPlayNumber;

    // Closing the camera or playing again takes over from this call, and may also make it fail
    function isOutdated(): boolean {
      return playNumber !== latestPlayNumber || stream?.getVideoTracks()[0] !== track;
    }

    try {
      await video.play();
    } catch (error) {
      if (!isOutdated()) handlePlayFailure(error);
      return;
    }
    if (isOutdated()) return;

    hasPlayed = true;

    await waitForNewFrame(video);
    // Unmuting the camera or returning to the page plays the video again
    if (isOutdated() || track.muted || isPageHidden()) return;

    onPlaying(track);
  }

  function resumeCamera(): void {
    // It's already being started, for example while the browser asks for permission
    if (isOpening) return;

    const track = stream?.getVideoTracks()[0];
    if (track === undefined || track.readyState === "ended") {
      void startCamera();
      return;
    }

    void playVideo(track, () => {
      // On hold again already, so leave it to the end of that
      if (!isOnHold()) void startCamera();
    });

    if (track.muted) {
      mutedTimeoutId = window.setTimeout(() => {
        if (track.muted) void startCamera();
      }, MUTED_CAMERA_WAIT_MS);
    }
  }

  function handleVisibilityChange(): void {
    window.clearTimeout(mutedTimeoutId);
    if (isPageHidden()) onPageHidden();
    else if (!isFrozen) resumeCamera();
  }

  function freeze(): void {
    isFrozen = true;
    window.clearTimeout(mutedTimeoutId);
    // Takes over from a call to play the video that is still under way
    latestPlayNumber++;
    video.pause();
  }

  function unfreeze(): void {
    if (!isFrozen || hasEnded) return;
    isFrozen = false;
    resumeCamera();
  }

  document.addEventListener("visibilitychange", handleVisibilityChange);
  void startCamera();

  return { freeze, unfreeze, end: endSession };
}
