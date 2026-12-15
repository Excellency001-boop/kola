import { useEffect, useState } from "react";
import { nowSeconds } from "./time";

/** Current unix time in seconds, refreshed on an interval so countdowns stay honest. */
export function useNow(everyMs = 15_000): number {
  const [now, setNow] = useState(nowSeconds);
  useEffect(() => {
    const t = setInterval(() => setNow(nowSeconds()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}
