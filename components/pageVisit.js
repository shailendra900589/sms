"use client";

import { createContext, useContext } from "react";

export const PageVisit = createContext({
  visit: 0,
  reopen: false,
  go: () => {},
});

export function usePageVisit() {
  return useContext(PageVisit);
}
