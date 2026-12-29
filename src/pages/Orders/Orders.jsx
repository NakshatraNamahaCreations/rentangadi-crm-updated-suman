

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Button, Card, Container, Form, Table } from "react-bootstrap";
import { MdVisibility } from "react-icons/md";
import {
  FaClipboardList,
  FaCheckCircle,
  FaTimesCircle,
  FaFileExport,
  FaRegCalendarAlt,
  FaListUl,
  FaTrashAlt,
} from "react-icons/fa";
import * as XLSX from "xlsx";
import { toast } from "react-hot-toast";
import moment from "moment";
import { useNavigate, useSearchParams } from "react-router-dom";
import Pagination from "../../components/Pagination";
import axios from "axios";
import { ApiURL } from "../../api";
import ConfirmPasswordModal from "../../components/ConfirmPasswordModal";
import BusyButton from "../../components/BusyButton";
import DatePicker from "react-datepicker";
import RecordCalendar from "../../components/RecordCalendar";
import DayRecordsModal from "../../components/DayRecordsModal";
import "react-datepicker/dist/react-datepicker.css";
import { money, M, currentRole } from "../../money";

const PAGE_SIZE = 10;

/* An order sits on every date in its slots, so one order can show on
   several days of the month. */
const orderDates = (order) =>
  (order?.slots || [])
    .map((slot) => moment(slot?.quoteDate, "DD-MM-YYYY", true))
    .filter((d) => d.isValid())
    .map((d) => d.format("YYYY-MM-DD"));

/* orderStatus is "Confirm" or "cancelled"; nothing else exists on the
   record, so the calendar colours and the legend use exactly those two. */
const isConfirmed = (order) =>
  String(order?.orderStatus || "").toLowerCase() === "confirm";

const isCancelled = (order) =>
  String(order?.orderStatus || "").toLowerCase() === "cancelled";

const grandTotalOf = (order) =>
  Number(order?.GrandTotal ?? order?.grandTotal) || 0;

/**
 * What the booking is worth before tax.
 *
 * GrandTotal is stored with GST already inside it, and GST is the rate - 18
 * on every one of the 1,751 orders sampled, never a rupee amount (enquiries
 * store theirs the other way round, which is why this cannot be shared with
 * the enquiry list). The screens asked for the figure before tax, so the
 * rate comes back off here and nowhere else.
 *
 * No rate on the row means nothing can be taken off, and the gross figure is
 * a better answer than a wrong one.
 */
const amountOf = (order) => {
  const gross = grandTotalOf(order);
  const rate = Number(order?.GST) || 0;
  return rate > 0 ? Math.round(gross / (1 + rate / 100)) : gross;
};


const toDDMMYYYY = (d) => {
  try {
    if (!d || !(d instanceof Date) || isNaN(d)) return "";
    return moment(d).format("DD-MM-YYYY");
  } catch (e) {
    return "";
  }
};

const parseDDMMYYYYToDate = (str) => {
  try {
    if (!str) return null;
    const m = moment(str, "DD-MM-YYYY", true);
    if (!m.isValid()) return null;
    return m.toDate();
  } catch (e) {
    return null;
  }
};

const Orders = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // ✅ Only FILTERS + PAGE stored in URL (NOT view)
  const qParam = searchParams.get("q") || "";
  const fromParam = searchParams.get("from") || "";
  const toParam = searchParams.get("to") || "";
  const pageParam = Number(searchParams.get("page") || "1");

  // ✅ View is always default Calendar on reload
  const [calendarDate, setCalendarDate] = useState(new Date());
  const [calendarVisible, setCalendarVisible] = useState([]);

  /* Which stretch of time the three tiles count. "calendarMonth" is what they
     have always done - follow the month on screen - and stays the default so
     the tiles and the squares under them keep agreeing by default. */
  const [statsPeriod, setStatsPeriod] = useState("calendarMonth");
  const [statsFrom, setStatsFrom] = useState(null);
  const [statsTo, setStatsTo] = useState(null);
  const [viewMode, setViewMode] = useState("calendar");
  /* The day whose total was clicked, or null. Holds the day's orders so
     the modal does not refetch what the calendar already has. */
  const [dayBreakdown, setDayBreakdown] = useState(null);

  const [orders, setOrders] = useState([]);

  /**
   * Deleting an order asks for the admin password, the same gate the enquiry
   * and quotation lists use. There was no way to delete an order at all
   * before this - only to cancel one, which leaves it in the list.
   *
   * The stock the order was holding is released by the server; the
   * quotation and enquiry behind it are left alone, because an order is one
   * outcome of an enquiry and not the record of it.
   */
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  /* Ticked rows, for deleting several at once - the same thing the enquiry
     and quotation lists already do. An order row is keyed by `id`, but the
     calendar path builds rows that carry `_id` instead, so both are read. */
  const [selectedOrders, setSelectedOrders] = useState([]);
  const rowId = (o) => o?.id || o?._id;

  const askToDelete = (ids) => {
    setDeleteError("");
    setPendingDelete(ids.filter(Boolean));
  };

  const runDelete = async (password) => {
    const ids = pendingDelete || [];
    setDeleting(true);
    setDeleteError("");

    /* What actually went through. Deleting several sends one request each,
       so a failure part-way leaves some already deleted - and listing them
       here is what keeps the table honest about which ones those were. A
       rejected password can only fail on the first request, since every
       request carries the same one, so a partial result always means a real
       error rather than a retypeable one. */
    const done = [];

    try {
      for (const id of ids) {
        await axios.delete(`${ApiURL}/order/deleteOrder/${id}`, {
          data: { password },
        });
        done.push(id);
      }

      setPendingDelete(null);
      toast.success(
        ids.length === 1 ? "Order deleted" : `${ids.length} orders deleted`
      );
    } catch (error) {
      const status = error?.response?.status;
      const message = error?.response?.data?.error;

      if (status === 400 || status === 401 || status === 403) {
        setDeleteError(message || "Password is not correct");
      } else {
        setPendingDelete(null);
        toast.error(message || "Failed to delete the order");
      }
    } finally {
      /* Whatever was deleted leaves the table, whether or not a later one in
         the batch failed. */
      if (done.length) {
        setOrders((prev) =>
          prev.filter((o) => !done.includes(o.id) && !done.includes(o._id))
        );
        setSelectedOrders((prev) => prev.filter((x) => !done.includes(x)));
      }
      setDeleting(false);
    }
  };

  const handleSelectRow = (id) =>
    setSelectedOrders((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );

  /* Selects what is on this page, which is what the box sits above. The
     enquiry and quotation lists read the same way. */
  const handleSelectAll = () =>
    setSelectedOrders(
      selectedOrders.length === paginatedOrders.length
        ? []
        : paginatedOrders.map(rowId).filter(Boolean)
    );

  const handleDeleteSelected = () => {
    if (!selectedOrders.length) return;
    askToDelete([...selectedOrders]);
  };

  const [searchQuery, setSearchQuery] = useState(qParam);
  /* "all" | "confirmed" | "cancelled". Nearly a hundred orders are already
     cancelled, and until now there was no way to separate them out. */
  const [statusFilter, setStatusFilter] = useState("all");
  const [fromDate, setFromDate] = useState(parseDDMMYYYYToDate(fromParam));
  const [toDate, setToDate] = useState(parseDDMMYYYYToDate(toParam));
  const [currentPage, setCurrentPage] = useState(
    Number.isFinite(pageParam) ? pageParam : 1
  );

  const setParam = (key, value) => {
    try {
      const next = new URLSearchParams(searchParams);
      if (!value) next.delete(key);
      else next.set(key, value);
      setSearchParams(next);
    } catch (e) {
      console.error(e);
    }
  };

  const setParamsBatch = (obj) => {
    try {
      const next = new URLSearchParams(searchParams);
      Object.entries(obj).forEach(([k, v]) => {
        if (!v) next.delete(k);
        else next.set(k, v);
      });
      setSearchParams(next);
    } catch (e) {
      console.error(e);
    }
  };

  // ✅ Keep filter state synced with URL (browser back/forward)
  useEffect(() => {
    try {
      setSearchQuery(qParam);
      setFromDate(parseDDMMYYYYToDate(fromParam));
      setToDate(parseDDMMYYYYToDate(toParam));
      setCurrentPage(Number.isFinite(pageParam) ? pageParam : 1);
    } catch (e) {
      console.error(e);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qParam, fromParam, toParam, pageParam]);

  // ✅ Fetch Orders once
  useEffect(() => {
    const fetchOrders = async () => {
      try {
        const res = await axios.get(`${ApiURL}/order/getallorder`);
        if (res.status === 200) {
          const transformed = (res.data.orderData || []).map((order) => {
            const slotsWithQuoteDates = (order.slots || []).map((slot) => ({
              ...slot,
              quoteDate: slot.quoteDate,
            }));

            return {
              ...order,
              companyName: order.clientName,
              executiveName: order.executivename,
              grandTotal: amountOf(order),
              bookingDate: order.createdAt,
              slots: slotsWithQuoteDates,
              address: order.Address,
              id: order._id,
              orderStatus: order.orderStatus,
            };
          });

          setOrders(transformed);
        } else {
          setOrders([]);
        }
      } catch (error) {
        setOrders([]);
      }
    };

    fetchOrders();
  }, []);

  /* A warehouse login sees confirmed orders and nothing else: an order
     that is not confirmed is not a job yet, and a cancelled one is a job
     that is off. The API enforces this - see middleware/warehouseOrders.js
     - and the same test is applied here so the table, the calendar, the
     counts and the export all agree with it rather than relying on what
     the server happened to send. */
  const warehouseOnly = currentRole() === "warehouse";

  // ✅ Filtered Orders (works for BOTH views)
  const filteredOrders = useMemo(() => {
    try {
      let data = warehouseOnly ? orders.filter(isConfirmed) : [...orders];
      const query = (searchQuery || "").toLowerCase().trim();

      if (query) {
        data = data.filter(
          (order) =>
            (order.companyName || "").toLowerCase().includes(query) ||
            (order.executiveName || "").toLowerCase().includes(query) ||
            (order.address || "").toLowerCase().includes(query) ||
            (order.orderStatus || "").toLowerCase().includes(query)
        );
      }

      if (statusFilter === "confirmed") {
        data = data.filter(isConfirmed);
      } else if (statusFilter === "cancelled") {
        data = data.filter(isCancelled);
      }

      if (fromDate instanceof Date && !isNaN(fromDate)) {
        data = data.filter((order) =>
          (order.slots || []).some((slot) =>
            moment(slot.quoteDate, "DD-MM-YYYY").isSameOrAfter(
              moment(fromDate),
              "day"
            )
          )
        );
      }

      if (toDate instanceof Date && !isNaN(toDate)) {
        data = data.filter((order) =>
          (order.slots || []).some((slot) =>
            moment(slot.quoteDate, "DD-MM-YYYY").isSameOrBefore(
              moment(toDate),
              "day"
            )
          )
        );
      }

      return data;
    } catch (e) {
      return [];
    }
  }, [orders, searchQuery, statusFilter, fromDate, toDate, warehouseOnly]);

  // ✅ Pagination
  const totalPages = Math.ceil(filteredOrders.length / PAGE_SIZE) || 1;
  const safePage = Math.min(Math.max(currentPage, 1), totalPages);

  const paginatedOrders = filteredOrders.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  // ✅ keep page in URL
  useEffect(() => {
    try {
      setParam("page", String(safePage));
    } catch (e) {
      console.error(e);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safePage]);

  // ✅ The calendar owns its own search/status/executive filters and reports
  // back what survived them, so the tiles stay in step with what is on screen.
  const handleCalendarVisible = useCallback(
    (rows) => setCalendarVisible(rows),
    []
  );

  /**
   * The tiles count the month on screen, not every order ever taken.
   *
   * They have always carried the month underneath - "December 2026" - while
   * the figure above it was the whole fifteen-hundred-order history, so the
   * heading and the number disagreed on every month of the year and the
   * tiles never moved when the month did.
   *
   * An order counts towards a month when any of its slots runs in it, which
   * is the same test getDates applies to put it on a day below, so a tile
   * and the squares under it cannot tell different stories. An order
   * spanning the turn of a month is counted in both, because it is running
   * in both.
   */
  /**
   * The chosen stretch, as two day keys and the words to print under the
   * tiles. `from`/`to` are inclusive and in YYYY-MM-DD, which is the same
   * shape orderDates returns - so they compare as plain strings and no
   * timezone gets a chance to move a day.
   *
   * Both null means no bounds at all, which is what "All time" is.
   */
  const statsRange = useMemo(() => {
    const key = (m) => m.format("YYYY-MM-DD");
    const span = (a, b, label) => ({ from: key(a), to: key(b), label });

    switch (statsPeriod) {
      case "today": {
        const d = moment();
        return span(d, d, d.format("DD MMM YYYY"));
      }
      case "yesterday": {
        const d = moment().subtract(1, "day");
        return span(d, d, d.format("DD MMM YYYY"));
      }
      case "week": {
        const a = moment().startOf("week");
        const b = moment().endOf("week");
        return span(a, b, a.format("DD MMM") + " – " + b.format("DD MMM YYYY"));
      }
      case "month": {
        const a = moment().startOf("month");
        return span(a, moment().endOf("month"), a.format("MMMM YYYY"));
      }
      case "year": {
        const a = moment().startOf("year");
        return span(a, moment().endOf("year"), a.format("YYYY"));
      }
      case "custom": {
        const a = statsFrom ? moment(statsFrom) : null;
        const b = statsTo ? moment(statsTo) : null;
        if (!a && !b) return { from: null, to: null, label: "Pick a date range" };
        if (a && b) return span(a, b, a.format("DD MMM YYYY") + " – " + b.format("DD MMM YYYY"));
        if (a) return { from: key(a), to: null, label: "From " + a.format("DD MMM YYYY") };
        return { from: null, to: key(b), label: "Up to " + b.format("DD MMM YYYY") };
      }
      case "all":
        return { from: null, to: null, label: "All time" };
      case "calendarMonth":
      default: {
        const a = moment(calendarDate).startOf("month");
        return span(a, moment(calendarDate).endOf("month"), a.format("MMMM YYYY"));
      }
    }
  }, [statsPeriod, statsFrom, statsTo, calendarDate]);

  const calendarStats = useMemo(() => {
    const { from, to } = statsRange;

    /* With no bounds, every order counts - including the few that carry no
       usable slot date at all. Those cannot belong to any month, so a dated
       range has to leave them out; "All time" would be wrong to. */
    const inRange =
      !from && !to
        ? calendarVisible
        : calendarVisible.filter((o) =>
            orderDates(o).some(
              (d) => (!from || d >= from) && (!to || d <= to)
            )
          );

    return {
      total: inRange.length,
      confirmed: inRange.filter(isConfirmed).length,
      /* Counted on the status itself rather than as "everything not
         confirmed", so a status added later is not silently filed here. */
      cancelled: inRange.filter(isCancelled).length,
      value: inRange.reduce((s, o) => s + amountOf(o), 0),
    };
  }, [calendarVisible, statsRange]);

  /* Switching to Custom with nothing picked would read as "All time" until
     the first date is chosen, which is not what picking Custom means. Start
     it on the month already on screen instead. */
  const onStatsPeriodChange = (value) => {
    if (value === "custom" && !statsFrom && !statsTo) {
      setStatsFrom(moment(calendarDate).startOf("month").toDate());
      setStatsTo(moment(calendarDate).endOf("month").toDate());
    }
    setStatsPeriod(value);
  };

  const calendarTiles = [
    {
      key: "total",
      label: "Total Orders",
      value: calendarStats.total,
      icon: FaClipboardList,
      tone: "amber",
    },
    {
      key: "confirmed",
      label: "Confirmed",
      value: calendarStats.confirmed,
      icon: FaCheckCircle,
      tone: "green",
    },
    {
      key: "cancelled",
      label: "Cancelled",
      value: calendarStats.cancelled,
      icon: FaTimesCircle,
      tone: "grey",
    },
  ];

  /* Exports the rows the calendar is showing, filters and all. */
  const handleExport = () => {
    try {
      const rows = (viewMode === "calendar" ? calendarVisible : filteredOrders).map(
        (o, i) => ({
          "#": i + 1,
          Client: o.companyName || "",
          Executive: o.executiveName || "",
          "Booking Date": o.bookingDate
            ? moment(o.bookingDate).format("DD-MM-YYYY")
            : "",
          "Event Dates": orderDates(o)
            .map((d) => moment(d, "YYYY-MM-DD").format("DD-MM-YYYY"))
            .join(", "),
          Address: o.address || "",
          /* Both, and labelled: the screen shows the first, and the
             second is what the invoice is actually for. */
          Subtotal: amountOf(o),
          "Grand Total (incl. GST)": money(grandTotalOf(o)),
          Status: o.orderStatus || "",
        })
      );
      const ws = XLSX.utils.json_to_sheet(rows);
      ws["!cols"] = [
        { wch: 5 }, { wch: 28 }, { wch: 18 }, { wch: 14 },
        { wch: 26 }, { wch: 34 }, { wch: 14 }, { wch: 22 }, { wch: 12 },
      ];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Orders");
      XLSX.writeFile(wb, `orders-${moment(calendarDate).format("YYYY-MM")}.xlsx`);
    } catch (e) {
      toast.error("Could not export the orders");
    }
  };

  // ✅ UI handlers
  const toggleView = () => {
    setViewMode((prev) => (prev === "calendar" ? "list" : "calendar"));
  };

  const onSearchChange = (val) => {
    setSearchQuery(val);
    setParamsBatch({ q: val || "", page: "1" });
  };

  const onFromChange = (date) => {
    setFromDate(date);
    setParamsBatch({ from: date ? toDDMMYYYY(date) : "", page: "1" });
  };

  const onToChange = (date) => {
    setToDate(date);
    setParamsBatch({ to: date ? toDDMMYYYY(date) : "", page: "1" });
  };

  const hasFilters = !!(searchQuery || fromDate || toDate || statusFilter !== "all");

  const clearFilters = () => {
    setSearchQuery("");
    setStatusFilter("all");
    setFromDate(null);
    setToDate(null);
    setParamsBatch({ q: "", from: "", to: "", page: "1" });
  };

  return (

    <Container className="my-4 qc">
      <style>
        {`
      .orders-datepicker-popper {
        z-index: 99999 !important;
      }
      .ord-period {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        margin-bottom: 12px;
        position: relative;
        z-index: 40;
      }
      .ord-period__label {
        font-size: 0.8rem;
        font-weight: 600;
        color: #6b7280;
        margin: 0;
      }
      .ord-period__select {
        width: auto;
        min-width: 160px;
      }
      .ord-period__dates {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .ord-period__dates .form-control {
        width: 130px;
      }
      .orders-filter-card {
        overflow: visible !important;
        position: relative;
        z-index: 20;
      }
    `}
      </style>
      <div className="qc-head">
        <span className="qc-head__icon">
          <FaClipboardList />
        </span>
        <div className="qc-head__text">
          <h2 className="qc-head__title">Order Management</h2>
          <p className="qc-head__sub">
            Track every order by the date its slot runs.
          </p>
        </div>
        <div className="qc-head__actions">
          {/* A warehouse login reads this list and deletes nothing from it.
              The API refuses either way - middleware/warehouseWrite.js. */}
          {!warehouseOnly && selectedOrders.length > 0 ? (
            <BusyButton
              variant="outline-danger"
              className="eq-ghost"
              onClick={handleDeleteSelected}
            >
              <FaTrashAlt /> Delete {selectedOrders.length}
            </BusyButton>
          ) : null}
          <Button className="eq-ghost" onClick={handleExport}>
            <FaFileExport /> Export
          </Button>
          <Button className="eq-primary" onClick={toggleView}>
            {viewMode === "calendar" ? (
              <>
                <FaListUl /> List View
              </>
            ) : (
              <>
                <FaRegCalendarAlt /> Calendar View
              </>
            )}
          </Button>
        </div>
      </div>

      {/* ✅ List view only: the calendar carries its own filter bar */}
      {viewMode === "list" ? (
      <Card
        className="shadow-sm mb-4 orders-filter-card"
        style={{ overflow: "visible", position: "relative", zIndex: 20 }}
      >
        <Card.Body>
          <div className="row align-items-center">
            <div className="col-md-3 mb-3 mb-md-0" style={{ position: "relative", zIndex: 30 }}>
              <DatePicker
                selected={fromDate}
                onChange={onFromChange}
                placeholderText="From Date"
                className="form-control form-control-sm"
                dateFormat="dd-MM-yyyy"
                isClearable
                popperClassName="orders-datepicker-popper"
                popperPlacement="bottom-start"
              />
            </div>

            <div className="col-md-3 mb-3 mb-md-0" style={{ position: "relative", zIndex: 30 }}>
              <DatePicker
                selected={toDate}
                onChange={onToChange}
                placeholderText="To Date"
                className="form-control form-control-sm"
                dateFormat="dd-MM-yyyy"
                isClearable
                popperClassName="orders-datepicker-popper"
                popperPlacement="bottom-start"
              />
            </div>

            <div className="col-md-3 mb-3 mb-md-0">
              <Form.Control
                type="text"
                placeholder="Search by Company, Executive, Address"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                size="sm"
              />
            </div>

            <div className="col-md-3">
              <Form.Select
                size="sm"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter by order status"
              >
                <option value="all">All Statuses</option>
                <option value="confirmed">Confirmed</option>
                {/* Nothing but confirmed orders reaches a warehouse login,
                    so the option would only ever empty the table. */}
                {warehouseOnly ? null : (
                  <option value="cancelled">Cancelled</option>
                )}
              </Form.Select>
            </div>
          </div>

          <div className="d-flex justify-content-end mt-3">
            {hasFilters && (
              <Button variant="outline-danger" size="sm" onClick={clearFilters}>
                Clear Filter
              </Button>
            )}
          </div>
        </Card.Body>
      </Card>
      ) : null}


      {/* ✅ Content */}
      {viewMode === "calendar" ? (
        <div className="qc">
          <div className="ord-period">
            <label className="ord-period__label" htmlFor="ord-period-select">
              Counts for
            </label>
            <Form.Select
              id="ord-period-select"
              size="sm"
              className="ord-period__select"
              value={statsPeriod}
              onChange={(e) => onStatsPeriodChange(e.target.value)}
            >
              <option value="calendarMonth">Calendar month</option>
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="week">This week</option>
              <option value="month">This month</option>
              <option value="year">This year</option>
              <option value="custom">Custom range</option>
              <option value="all">All time</option>
            </Form.Select>

            {statsPeriod === "custom" ? (
              <div className="ord-period__dates">
                <DatePicker
                  selected={statsFrom}
                  onChange={setStatsFrom}
                  selectsStart
                  startDate={statsFrom}
                  endDate={statsTo}
                  placeholderText="From"
                  className="form-control form-control-sm"
                  dateFormat="dd-MM-yyyy"
                  isClearable
                  popperClassName="orders-datepicker-popper"
                  popperPlacement="bottom-start"
                />
                <DatePicker
                  selected={statsTo}
                  onChange={setStatsTo}
                  selectsEnd
                  startDate={statsFrom}
                  endDate={statsTo}
                  minDate={statsFrom}
                  placeholderText="To"
                  className="form-control form-control-sm"
                  dateFormat="dd-MM-yyyy"
                  isClearable
                  popperClassName="orders-datepicker-popper"
                  popperPlacement="bottom-start"
                />
              </div>
            ) : null}
          </div>

          <div className="eq-stats">
            {calendarTiles.map((t) => (
              <div className={`eq-stat is-${t.tone}`} key={t.key}>
                <span className="eq-stat__icon">
                  <t.icon />
                </span>
                <div className="eq-stat__body">
                  <span className="eq-stat__label">{t.label}</span>
                  <span className="eq-stat__value">{t.value}</span>
                  <span className="eq-stat__hint">{statsRange.label}</span>
                </div>
              </div>
            ))}
          </div>

          <RecordCalendar
            records={filteredOrders}
            month={calendarDate}
            onMonthChange={(m) => setCalendarDate(m.toDate())}
            getDates={orderDates}
            getTitle={(o) => o.companyName || o.clientName || "Unnamed client"}
            getSubtitle={(o) => o.address || ""}
            getAmount={amountOf}
            getExecutive={(o) => o.executiveName || o.executivename || ""}
            isDone={isConfirmed}
            isCancelled={isCancelled}
            unit="orders"
            unitOne="order"
            doneLabel="Confirmed"
            pendingLabel="Unconfirmed"
            /* No "Upcoming" panel, same as the quotation calendar. */
            showUpcoming={false}
            getStatusLabel={(o) => {
              // The record stores "Confirm"/"cancelled"; anything else is
              // shown exactly as it came back.
              const v = String(o.orderStatus || "").toLowerCase();
              if (v === "confirm") return "Confirmed";
              if (v === "cancelled") return "Cancelled";
              return o.orderStatus || "";
            }}
            onAmountClick={({ date, records }) =>
              setDayBreakdown({
                dateLabel: date?.isValid?.() ? date.format("DD MMM YYYY") : "",
                orders: records,
              })
            }
            onSelect={(o) => navigate(`/orders-details/${o.id || o._id}`)}
            onVisibleChange={handleCalendarVisible}
          />
        </div>
      ) : (
        <Card className="shadow-sm">
          <div className="table-responsive">
            <Table striped bordered hover className="mb-0" style={{ fontSize: "0.85rem" }}>
              <thead style={{ backgroundColor: "#f8f9fa" }}>
                <tr>
                  {/* The ticks are here to pick rows to delete, and a
                      warehouse login cannot delete, so the column goes
                      with the button rather than sitting there inert. */}
                  {warehouseOnly ? null : (
                    <th style={{ width: 42 }}>
                      <input
                        type="checkbox"
                        checked={
                          paginatedOrders.length > 0 &&
                          selectedOrders.length === paginatedOrders.length
                        }
                        onChange={handleSelectAll}
                        aria-label="Select all on this page"
                      />
                    </th>
                  )}
                  <th style={{ width: "10%" }}>Booking Date</th>
                  <th style={{ width: "15%" }}>Company Name</th>
                  <th style={{ width: "15%" }}>Executive Name</th>
                  <th style={{ width: "10%" }} title="Before GST">
                    Subtotal
                  </th>
                  <th style={{ width: "10%" }}>Event Date</th>
                  <th style={{ width: "25%" }}>Address</th>
                  <th style={{ width: "10%" }}>Status</th>
                  <th style={{ width: "10%" }} className="text-center">Action</th>
                </tr>
              </thead>

              <tbody>
                {paginatedOrders.map((order) => {
                  const quoteDate =
                    order.slots?.length > 0 ? order.slots[0].quoteDate : "";
                  return (
                    <tr key={order.id} style={{ verticalAlign: "middle" }}>
                      {warehouseOnly ? null : (
                        <td>
                          <input
                            type="checkbox"
                            checked={selectedOrders.includes(rowId(order))}
                            onChange={() => handleSelectRow(rowId(order))}
                            aria-label={"Select order " + (order.id || "")}
                          />
                        </td>
                      )}
                      <td>{moment(order.bookingDate).format("DD-MM-YYYY")}</td>
                      <td>{order.companyName}</td>
                      <td>{order.executiveName}</td>
                      <td><M>{order.grandTotal}</M></td>
                      <td>{quoteDate}</td>
                      <td>{order.address}</td>
                      <td
                        style={{
                          color:
                            order.orderStatus === "Confirm"
                              ? "green"
                              : order.orderStatus === "cancelled"
                                ? "red"
                                : "black",
                          fontWeight: "600",
                        }}
                      >
                        {order.orderStatus}
                      </td>
                      <td className="text-center">
                        <Button
                          variant="outline-dark"
                          size="sm"
                          onClick={() => navigate(`/orders-details/${order.id}`)}
                          title="View"
                        >
                          <MdVisibility />
                        </Button>
                        {/* Deleting asks for the admin password; the server
                            is what enforces it. */}
                        {warehouseOnly ? null : (
                          <Button
                            variant="outline-danger"
                            size="sm"
                            className="ms-2"
                            onClick={() => askToDelete([order.id || order._id])}
                            title="Delete order"
                          >
                            <FaTrashAlt />
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}

                {paginatedOrders.length === 0 && (
                  <tr>
                    <td colSpan="9" className="text-center text-muted">
                      No orders found.
                    </td>
                  </tr>
                )}
              </tbody>
            </Table>
          </div>

          <Pagination
            totalItems={filteredOrders.length}
            itemsPerPage={PAGE_SIZE}
            currentPage={safePage}
            onPageChange={(p) => {
              setCurrentPage(p);
              setParam("page", String(p));
            }}
          />
        </Card>
      )}

      <DayRecordsModal
        show={Boolean(dayBreakdown)}
        onHide={() => setDayBreakdown(null)}
        dateLabel={dayBreakdown?.dateLabel}
        records={dayBreakdown?.orders || []}
        variant="order"
      />

      <ConfirmPasswordModal
        show={Boolean(pendingDelete)}
        onHide={() => setPendingDelete(null)}
        onConfirm={runDelete}
        busy={deleting}
        error={deleteError}
        title={
          (pendingDelete || []).length > 1
            ? `Delete ${pendingDelete.length} orders?`
            : "Delete this order?"
        }
        message={
          (pendingDelete || []).length > 1
            ? `${pendingDelete.length} orders will be removed and the stock they were holding released. The quotations and enquiries behind them are kept.`
            : "The order will be removed and the stock it was holding released. The quotation and enquiry behind it are kept."
        }
        confirmLabel={
          (pendingDelete || []).length > 1
            ? `Delete ${pendingDelete.length}`
            : "Delete order"
        }
      />
    </Container>
  );
};

export default Orders;
