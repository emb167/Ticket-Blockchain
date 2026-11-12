import { useEffect, useState } from "react";

// Tiny hash router: #/  #/ticket/1  #/tickets  #/events  #/door
// Hash links work as shareable URLs without any server setup.
export type Route =
  | { page: "home" }
  | { page: "ticket"; id: string }
  | { page: "tickets" }
  | { page: "events" }
  | { page: "door" };

function parse(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/");
  if (parts[0] === "ticket" && /^\d+$/.test(parts[1] ?? "")) return { page: "ticket", id: parts[1] };
  if (parts[0] === "tickets") return { page: "tickets" };
  if (parts[0] === "events") return { page: "events" };
  if (parts[0] === "door") return { page: "door" };
  return { page: "home" };
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(window.location.hash));
  useEffect(() => {
    const on = () => {
      setRoute(parse(window.location.hash));
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

export const go = (path: string) => {
  window.location.hash = path;
};

export const ticketLink = (id: bigint | string) => `${window.location.origin}${window.location.pathname}#/ticket/${id}`;
