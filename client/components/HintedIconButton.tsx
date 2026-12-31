import React, { useEffect, useRef, useState } from "react";

import classNames from "classnames";
import Button from "react-bootstrap/Button";
import Overlay from "react-bootstrap/Overlay";
import Tooltip from "react-bootstrap/Tooltip";

import { IconDefinition } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

import "@client/scss/hinted_icon_button.scss";

const LONG_PRESS_MS = 500;
// Leaves time to read the hint once the finger is out of the way
const HINT_AFTER_LONG_PRESS_MS = 3000;

interface Props {
  icon: IconDefinition;
  /** Also what screen readers call the button. */
  hint: string;
  /** Spins the icon and ignores taps. */
  isBusy: boolean;
  className?: string;
  onClick: () => void;
}

/** An icon-only button that explains itself on hover, keyboard focus or a long press. */
export function HintedIconButton({ icon, hint, isBusy, className, onClick }: Props) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const hintTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const wasLongPressedRef = useRef(false);
  const [isHintShown, setIsHintShown] = useState(false);

  useEffect(() => () => clearTimeout(hintTimerRef.current), []);

  function changeHintLater(isShown: boolean, delayMs: number): void {
    clearTimeout(hintTimerRef.current);
    hintTimerRef.current = setTimeout(() => {
      if (isShown) wasLongPressedRef.current = true;
      setIsHintShown(isShown);
    }, delayMs);
  }

  function hideHint(): void {
    clearTimeout(hintTimerRef.current);
    setIsHintShown(false);
  }

  function handlePointerDown(event: React.PointerEvent): void {
    wasLongPressedRef.current = false;
    if (event.pointerType === "mouse") return;

    hideHint();
    changeHintLater(true, LONG_PRESS_MS);
  }

  function handlePressEnd(event: React.PointerEvent): void {
    if (event.pointerType === "mouse") return;

    if (wasLongPressedRef.current) {
      changeHintLater(false, HINT_AFTER_LONG_PRESS_MS);
    } else {
      clearTimeout(hintTimerRef.current);
    }
  }

  function handleClick(event: React.MouseEvent): void {
    // Lifting the finger after a long press also clicks. A keyboard's click has a detail of 0.
    const isEndOfLongPress = wasLongPressedRef.current && event.detail !== 0;
    wasLongPressedRef.current = false;
    if (!isEndOfLongPress && !isBusy) onClick();
  }

  return (
    <>
      <Button
        ref={buttonRef}
        variant="link"
        className={classNames("hinted-icon-button", className)}
        aria-label={hint}
        // Not `disabled`, which would drop the focus and leave the hint stuck open
        aria-disabled={isBusy}
        onClick={handleClick}
        onPointerEnter={(event) => {
          if (event.pointerType === "mouse") setIsHintShown(true);
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") hideHint();
        }}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePressEnd}
        onPointerCancel={handlePressEnd}
        onContextMenu={(event) => {
          if (wasLongPressedRef.current) event.preventDefault();
        }}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) setIsHintShown(true);
        }}
        onBlur={hideHint}
      >
        <FontAwesomeIcon icon={icon} spin={isBusy} />
      </Button>
      <Overlay target={buttonRef} show={isHintShown} placement="bottom" transition={false}>
        <Tooltip>{hint}</Tooltip>
      </Overlay>
    </>
  );
}
