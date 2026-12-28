/**
 * Who may see a cost.
 *
 * A warehouse login sees none, anywhere. The API already refuses to send
 * amounts to one (see the backend's middleware/moneyGuard), so this is the
 * other half: the screens put a dash where the figure would have gone,
 * instead of printing a rupee sign in front of nothing.
 *
 * The role is read from the signed-in token rather than from a key of its
 * own. The token is the one thing the app has always stored and always
 * mirrors into a remembered session, so this works for somebody who was
 * already signed in when the change shipped, with no second login and no
 * extra field to keep in step. It is not a security check - the token is
 * the user's own and they can read it themselves - and it does not need to
 * be, because the amounts are not in the response to begin with.
 */

const b64urlDecode = (segment) => {
  const padded = segment.replace(/-/g, "+").replace(/_/g, "/");
  const json = atob(padded.padEnd(padded.length + ((4 - (padded.length % 4)) % 4), "="));
  /* A name with an accent in it arrives as UTF-8 bytes out of atob. */
  return decodeURIComponent(
    Array.from(json, (c) => "%" + c.charCodeAt(0).toString(16).padStart(2, "0")).join("")
  );
};

/** The signed-in admin's role, or "" when there is no readable token. */
export const currentRole = () => {
  try {
    const token = sessionStorage.getItem("token");
    if (!token) return "";
    const parts = token.split(".");
    if (parts.length < 2) return "";
    const payload = JSON.parse(b64urlDecode(parts[1]));
    return String(payload?.role || "");
  } catch (err) {
    /* A token we cannot read tells us nothing, and refusing to show costs
       on that basis would lock an admin out of their own figures. */
    return "";
  }
};

/** What goes in place of a hidden amount. */
export const MONEY_HIDDEN = "\u2014";

/** False only for a warehouse login. */
export const canSeeMoney = () => currentRole() !== "warehouse";

/**
 * Wraps an amount exactly as it was already written.
 *
 * `<M>&#8377; {order.GrandTotal}</M>` prints what it always printed for
 * everyone who may see it, and a dash for everyone who may not. Wrapping
 * rather than reformatting is deliberate: every screen keeps its own
 * rounding, grouping and symbol, and nothing about the visible output
 * changes for an admin.
 */
export const M = ({ children }) => (canSeeMoney() ? <>{children}</> : <>{MONEY_HIDDEN}</>);

/**
 * The same thing for a string - a PDF cell, an Excel column, a chart label,
 * an aria-label. Pass what you would have shown; get it back, or a dash.
 */
export const money = (text) => (canSeeMoney() ? text : MONEY_HIDDEN);

/**
 * For a column, a card or a whole section that is nothing but money and
 * reads as an empty shell with dashes in it.
 */
export const MoneyOnly = ({ children }) => (canSeeMoney() ? <>{children}</> : null);

export default M;
