
import { Link, useLocation } from "react-router-dom";
import {
  FaClipboardList,
  FaTags,
  FaBoxOpen,
  FaUserFriends,
  FaShoppingBag,
  FaCalendarAlt,
  FaFileInvoiceDollar,
  FaFileContract,
  FaChartBar,
  FaChartLine,
  FaCog,
  FaTimes,
  FaExclamationTriangle
} from "react-icons/fa";
import { MdDashboard, MdInventory, MdOutlineSupportAgent } from "react-icons/md";
// The logo PNGs are all white-on-transparent full lockups, so the sidebar
// badge is rendered typographically from the brand monogram instead.
import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { ApiURL } from "../api";
import { toneForPath } from "../config/pageTones";
import { MENU_ITEMS, readPermissions } from "../permissions";

/* Icons live here rather than in the shared list, which the router also
   reads and which has no business importing React components. Keyed by
   path: two entries share the "quotation" key, but every path is unique. */
const ICONS = {
  "/dashboard": MdDashboard,
  "/enquiry-list": MdOutlineSupportAgent,
  "/enquiry-calender": FaCalendarAlt,
  "/quotation": FaFileInvoiceDollar,
  "/qt-calender": FaCalendarAlt,
  "/orders": FaShoppingBag,
  "/client": FaUserFriends,
  "/product-management": FaBoxOpen,
  "/inventory-product-list": MdInventory,
  "/master": FaClipboardList,
  "/banner": FaTags,
  "/damaged-products": FaExclamationTriangle,
  "/reports": FaChartLine,
  "/terms-conditions": FaFileContract,
  "/settings": FaCog,
};

const Sidebars = ({ isOpen = false, onClose = () => { } }) => {
  const [userAccess, setUserAccess] = useState({});
  const location = useLocation();
  const token = sessionStorage.getItem("token");

  const menuItems = useMemo(
    () => MENU_ITEMS.map((item) => ({ ...item, icon: ICONS[item.path] })),
    []
  );

  useEffect(() => {
    const fetchAdminPermissions = async () => {
      try {
        // ✅ 1) read from session first
        const cached = readPermissions();
        if (cached) {
          setUserAccess(cached);
          return;
        }

        // ✅ 2) fallback fetch from API
        const res = await axios.get(`${ApiURL}/admins/permissions`, {
          headers: { Authorization: `Bearer ${token}` },
        });

        const perms = res?.data?.admin?.permissions || {};

        sessionStorage.setItem(
          "permissions",
          JSON.stringify({
            data: perms,
          })
        );

        setUserAccess(perms);
      } catch (error) {
        console.error("fetchAdminPermissions error:", error);
      }
    };

    fetchAdminPermissions();
  }, [token]);

  // ✅ filter menu items by permissions
  const filtered = useMemo(() => {
    try {
      const perms = userAccess && typeof userAccess === "object" ? userAccess : {};
      return menuItems.filter((item) => Boolean(perms?.[item.key]));
    } catch (err) {
      console.error("menu filter error:", err);
      return [];
    }
  }, [menuItems, userAccess]);

  // Keep the declared group order, dropping sections left empty by permissions.
  const sections = useMemo(() => {
    const order = [];
    const bucket = {};
    filtered.forEach((item) => {
      const g = item.group || "";
      if (!bucket[g]) {
        bucket[g] = [];
        order.push(g);
      }
      bucket[g].push(item);
    });
    return order.map((g) => ({ label: g, items: bucket[g] }));
  }, [filtered]);

  const isActiveLink = (path) => {
    try {
      return location.pathname.includes(path);
    } catch (err) {
      return false;
    }
  };

  return (
    <div
      className={`flex-column flex-shrink-0 vh-100 position-fixed sidebar-scroll app-sidebar ${isOpen ? "is-open" : ""
        }`}
      style={{ overflowY: "auto", overflowX: "hidden" }}
    >
      <div className="sidebar-brand">
        <Link
          to="/dashboard"
          onClick={onClose}
          className="sidebar-brand__link"
          aria-label="Rent Angadi dashboard"
        >
          <span className="sidebar-brand__mark" aria-hidden="true">RA</span>
          <span className="sidebar-brand__text">
            <span className="sidebar-brand__name">Rent Angadi</span>
            <span className="sidebar-brand__sub">Admin CRM</span>
          </span>
        </Link>
        <button
          type="button"
          className="btn btn-sm sidebar-close d-lg-none"
          onClick={onClose}
          aria-label="Close menu"
        >
          <FaTimes />
        </button>
      </div>

      <nav className="sidebar-nav">
        {sections.map((section) => (
          <div
            key={section.label}
            className="sidebar-group"
            data-group={section.label}
          >
            {section.label ? (
              <div className="sidebar-section-label">{section.label}</div>
            ) : null}
            <ul className="nav flex-column">
              {section.items.map((item, index) => (
                <li
                  key={`${item.path}-${index}`}
                  className="nav-item"
                  data-tone={toneForPath(item.path)}
                >
                  <Link
                    to={item.path}
                    onClick={onClose}
                    className={`${isActiveLink(item.path) ? "custom-bg" : ""} nav-link`}
                  >
                    <span className="rt-navicon">
                      <item.icon />
                    </span>
                    <span>{item.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

    </div>
  );
};

export default Sidebars;
