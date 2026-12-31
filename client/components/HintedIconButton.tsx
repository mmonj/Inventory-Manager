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

type TTouchPress = "none" | "pressed" | "long-pressed";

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
  const touchPressRef = useRef<TTouchPress>("none");
  const [isHintShown, setIsHintShown] = useState(false);

  useEffect(() => () => clearTimeout(hintTimerRef.current), []);

  function startLongPress(): void {
    clearTimeout(hintTimerRef.current);
    touchPressRef.current = "long-pressed";
    setIsHintShown(true);
  }

  function hideHint(): void {
    clearTimeout(hintTimerRef.current);
    setIsHintShown(false);
  }

  function handlePointerDown(event: React.PointerEvent): void {
    touchPressRef.current = "none";
    if (event.pointerType === "mouse") return;

    hideHint();
    touchPressRef.current = "pressed";
    hintTimerRef.current = setTimeout(startLongPress, LONG_PRESS_MS);
  }

  function handlePressEnd(event: React.PointerEvent): void {
    if (event.pointerType === "mouse") return;

    clearTimeout(hintTimerRef.current);
    if (touchPressRef.current === "long-pressed") {
      hintTimerRef.current = setTimeout(hideHint, HINT_AFTER_LONG_PRESS_MS);
    } else {
      touchPressRef.current = "none";
    }
  }

  function handleContextMenu(event: React.MouseEvent): void {
    // A mouse's right click keeps its menu
    if (touchPressRef.current === "none") return;

    event.preventDefault();
    // Phones can count a press as long sooner than we do, and then send no click
    if (touchPressRef.current === "pressed") startLongPress();
  }

  function handleClick(event: React.MouseEvent): void {
    // Lifting the finger after a long press can also click. A keyboard's click has a detail of 0.
    const isEndOfLongPress = touchPressRef.current === "long-pressed" && event.detail !== 0;
    touchPressRef.current = "none";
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
        onContextMenu={handleContextMenu}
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
