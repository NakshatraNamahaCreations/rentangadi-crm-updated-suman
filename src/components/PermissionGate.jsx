import { useLocation, Navigate } from "react-router-dom";
import { canOpen, landingPath, readPermissions } from "../permissions";

/**
 * Keeps a page from rendering for somebody whose menu does not hold it.
 *
 * Hiding a link was never enough on its own: the route still rendered for
 * anyone signed in, so the address bar was a way straight past the sidebar.
 * This sits inside the layout and around the routes, so one check covers
 * every page rather than each route carrying its own wrapper.
 *
 * Somebody sent away lands on the first page they are allowed to open, which
 * is also where signing in now takes them.
 */
export default function PermissionGate({ children }) {
  const location = useLocation();
  const perms = readPermissions();

  if (canOpen(perms, location.pathname)) return children;

  const home = landingPath(perms);

  /* An account with nothing switched on would bounce between pages forever,
     so it is told plainly instead. */
  if (!home) return <NoAccess />;

  return <Navigate to={home} replace />;
}

function NoAccess() {
  return (
    <div className="app-page">
      <div className="no-access">
        <h2 className="no-access__title">No pages are available</h2>
        <p className="no-access__text">
          This account has not been given access to any page yet. Ask an
          administrator to set your permissions, then sign in again.
        </p>
      </div>
    </div>
  );
}
