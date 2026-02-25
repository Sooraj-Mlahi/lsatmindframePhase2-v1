import { useEffect, useCallback } from "react";
import { useBlocker } from "react-router-dom";

export function useSessionGuard(isActive: boolean) {
  const blocker = useBlocker(
    useCallback(
      ({ currentLocation, nextLocation }) =>
        isActive && currentLocation.pathname !== nextLocation.pathname,
      [isActive]
    )
  );

  useEffect(() => {
    if (!isActive) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isActive]);

  return blocker;
}
