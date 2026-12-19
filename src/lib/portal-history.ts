// A browser history that shows clean addresses on b2b and admin while the app keeps its /admin/... paths
// (see portal.ts). Used only on those two portals; everywhere else App uses the normal BrowserRouter.
import { UNSAFE_createBrowserHistory as createBrowserHistory, parsePath, type HistoryRouterProps, type Path, type To } from "react-router";
import { toBrowserPath, toInternalPath, type Portal } from "@/lib/portal";

type History = HistoryRouterProps["history"];

export function createPortalHistory(portal: Portal): History {
  const base = createBrowserHistory({ v5Compat: true });
  const toBrowser = (to: To): To => {
    const path: Partial<Path> = typeof to === "string" ? parsePath(to) : to;
    return path.pathname === undefined ? to : { ...path, pathname: toBrowserPath(portal, path.pathname) };
  };
  const toInternal = <T extends { pathname: string }>(location: T): T => ({ ...location, pathname: toInternalPath(portal, location.pathname) });
  return {
    get action() { return base.action; },
    get location() { return toInternal(base.location); },
    createHref: (to) => base.createHref(toBrowser(to)),
    createURL: (to) => base.createURL(toBrowser(to)),
    encodeLocation: (to) => toInternal(base.encodeLocation(toBrowser(to))),
    push: (to, state) => base.push(toBrowser(to), state),
    replace: (to, state) => base.replace(toBrowser(to), state),
    go: (delta) => base.go(delta),
    listen: (listener) => base.listen((update) => listener({ ...update, location: toInternal(update.location) })),
  };
}
