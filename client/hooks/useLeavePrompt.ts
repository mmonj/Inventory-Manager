import { useEffect } from "react";

function askBeforeLeaving(event: BeforeUnloadEvent): void {
  event.preventDefault();
}

// Covers every way of leaving the page (Back, any link, reload), so links need no guards of their
// own. Browsers only show the prompt once the page has been tapped.
export function useLeavePrompt(): void {
  useEffect(() => {
    window.addEventListener("beforeunload", askBeforeLeaving);
    return () => {
      window.removeEventListener("beforeunload", askBeforeLeaving);
    };
  }, []);
}
