"use client";

import { usePathname } from "next/navigation";

/** Remount page content on every menu/tab navigation so forms and lists reload. */
export default function RouteRefresh({ children }) {
  const path = usePathname();
  return <div key={path} className="route-page">{children}</div>;
}