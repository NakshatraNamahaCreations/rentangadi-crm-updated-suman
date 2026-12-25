/**
 * Who may open which page.
 *
 * The sidebar has always filtered its links by the signed-in admin's
 * permissions, but the router never checked anything: every route rendered
 * for anyone who was logged in, and "/" rendered the Dashboard. So a
 * warehouse account whose menu holds nothing but Orders still landed on the
 * Dashboard after signing in and read the whole business off it - order,
 * quotation and client counts, revenue trends, the lot - and could reach any
 * other page by typing its address.
 *
 * The list below is the one place that knows which permission unlocks which
 * page. The sidebar builds its menu from it and the router guards every
 * route with it, so a link that is hidden cannot be reached by hand either.
 */

/* The pages that appear in the sidebar, in the order they appear.
   `key` is the permission that unlocks the page; two entries may share one
   (the quotation calendar rides on the quotation permission). Icons live in
   the sidebar, keyed by path - paths are unique here, keys are not. */
export const MENU_ITEMS = [
  { key: "dashboard", name: "Dashboard", path: "/dashboard", group: "" },

  { key: "enquiryList", name: "Enquiry List", path: "/enquiry-list", group: "Sales" },
  { key: "enquiryCalendar", name: "Enquiry Calendar", path: "/enquiry-calender", group: "Sales" },
  { key: "quotation", name: "Quotation", path: "/quotation", group: "Sales" },
  { key: "quotation", name: "Quotation Calendar", path: "/qt-calender", group: "Sales" },
  { key: "orders", name: "Orders", path: "/orders", group: "Sales" },
  { key: "clients", name: "Clients", path: "/client", group: "Sales" },

  { key: "productManagement", name: "Product Management", path: "/product-management", group: "Catalogue" },
  { key: "inventoryProductList", name: "Inventory Product List", path: "/inventory-product-list", group: "Catalogue" },
  { key: "master", name: "Master", path: "/master", group: "Catalogue" },
  { key: "banner", name: "Banner", path: "/banner", group: "Catalogue" },
  { key: "damagedAndLost", name: "Damaged/Lost", path: "/damaged-products", group: "Catalogue" },

  { key: "reports", name: "Reports", path: "/reports", group: "Reports" },

  { key: "termsAndConditions", name: "Terms & Conditions", path: "/terms-conditions", group: "Settings" },
  { key: "settings", name: "Settings", path: "/settings", group: "Settings" },
];

/**
 * Pages that are not in the menu but belong to one that is - a detail page,
 * a form, a printable sheet. They take their parent's permission, so an
 * account that cannot open Orders cannot open one order either.
 *
 * Longest prefix wins, so "/quotation/invoice" is matched before
 * "/quotation".
 */
const CHILD_ROUTES = [
  { prefix: "/orders-details", key: "orders" },
  { prefix: "/orders-by-date", key: "orders" },
  { prefix: "/order-sheet", key: "orders" },
  { prefix: "/order-pdf", key: "orders" },
  { prefix: "/invoice", key: "orders" },

  { prefix: "/quotation/invoice", key: "quotation" },
  { prefix: "/quotation-details", key: "quotation" },
  { prefix: "/quotations-by-date", key: "quotation" },

  { prefix: "/enquiry-details", key: "enquiryList" },
  { prefix: "/enquiries-by-date", key: "enquiryList" },
  { prefix: "/add-new-enquiry", key: "enquiryList" },
  { prefix: "/edit-enquiry", key: "enquiryList" },

  { prefix: "/add-product", key: "productManagement" },
  { prefix: "/edit-product", key: "productManagement" },
  { prefix: "/product-details", key: "productManagement" },

  { prefix: "/add-client", key: "clients" },

  { prefix: "/payment-report", key: "paymentReport" },
  { prefix: "/refurbihsment-report", key: "refurbishmentReport" },
  { prefix: "/refurbishment-invoice", key: "refurbishmentReport" },
];

/** The signed-in admin's permissions, or null when none are known yet. */
export const readPermissions = () => {
  try {
    const stored = sessionStorage.getItem("permissions");
    if (!stored) return null;

    const parsed = JSON.parse(stored);
    /* Stored either bare or wrapped in { data }, depending on whether it
       came from the login response or the permissions endpoint. */
    const perms =
      parsed?.data && typeof parsed.data === "object" ? parsed.data : parsed;

    return perms && typeof perms === "object" ? perms : null;
  } catch (err) {
    console.error("readPermissions error:", err);
    return null;
  }
};

/** The permission a path needs, or null when the path is not restricted. */
export const permissionForPath = (pathname) => {
  const path = String(pathname || "").split("?")[0].replace(/\/+$/, "") || "/";

  const exact = MENU_ITEMS.find((item) => item.path === path);
  if (exact) return exact.key;

  /* Longest prefix first, so a more specific child route wins. */
  const child = [...CHILD_ROUTES]
    .sort((a, b) => b.prefix.length - a.prefix.length)
    .find((r) => path === r.prefix || path.startsWith(r.prefix + "/"));

  return child ? child.key : null;
};

/**
 * Whether this admin may open this path.
 *
 * Unknown permissions mean "allow": they are read from session storage, and
 * blocking the whole app because a page loaded a moment before they were
 * written would be far worse than the brief window it closes. Everything the
 * guard protects is a screen, not a secret - the backend checks the token on
 * every request regardless.
 */
export const canOpen = (perms, pathname) => {
  if (!perms) return true;

  const needed = permissionForPath(pathname);
  if (!needed) return true;

  return Boolean(perms[needed]);
};

/**
 * Where to send somebody who has just signed in, or who asked for a page
 * they may not open: the Dashboard if they have it, otherwise the first page
 * in the menu that they do. Null when they have none at all.
 */
export const landingPath = (perms) => {
  if (!perms) return "/dashboard";

  const allowed = MENU_ITEMS.find((item) => Boolean(perms[item.key]));
  return allowed ? allowed.path : null;
};
