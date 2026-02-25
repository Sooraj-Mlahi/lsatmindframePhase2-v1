import { useEffect, useCallback, useRef } from "react";
import { useBlocker } from "react-router-dom";

export function useSessionGuard(isActive: boolean, isFinishing?: boolean) {
  const isFinishingRef = useRef(isFinishing);
  isFinishingRef.current = isFinishing;

  const blocker = useBlocker(
    useCallback(
      ({ currentLocation, nextLocation }) =>
        isActive && !isFinishingRef.current && currentLocation.pathname !== nextLocation.pathname,
      [isActive]
    )
  );

  useEffect(() => {
    if (!isActive || isFinishing) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isFinishingRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isActive, isFinishing]);

  return blocker;
}
