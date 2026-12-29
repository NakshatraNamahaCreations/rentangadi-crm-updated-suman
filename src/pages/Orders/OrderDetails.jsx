import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  Card,
  Table,
  Button,
  Row,
  Col,
  Modal,
  Form,
  Spinner,
  Container,
} from "react-bootstrap";
import { Link, useFetcher, useNavigate, useParams } from "react-router-dom";
import axios from "axios";
import Select from "react-select";
import {
  FaEdit,
  FaTrashAlt,
  FaCheck,
  FaTimes,
  FaHome,
  FaChevronRight,
  FaFilePdf,
  FaFileInvoiceDollar,
  FaPhoneAlt,
  FaMapMarkerAlt,
  FaUserTie,
  FaRupeeSign,
  FaRegCalendarAlt,
  FaClock,
  FaSyncAlt,
  FaBan,
  FaPlus,
  FaBoxOpen,
  FaGripVertical,
} from "react-icons/fa";
import moment from "moment";
import PendingQuotationsModal from "../../components/PendingQuotationsModal";
import BlockedOrdersModal from "../../components/BlockedOrdersModal";
import { ApiURL, ImageApiURL } from "../../api";
import { toast } from "react-hot-toast";
import DatePicker from "react-datepicker";
import jsPDF from "jspdf";
import html2canvas from "html2canvas";
import BusyButton from "../../components/BusyButton";
import { canEditRecords, READ_ONLY_HINT } from "../../access";
import AddressEdit from "../../components/AddressEdit";
import { M, money } from "../../money";

/**
 * Availability for a set of products over a date range.
 *
 * Two things on this page want the same answer at the same moment: the table
 * of stock, and the per-product availability merged into the rows. They asked
 * separately, with the same three values in a different order, so every order
 * opened made the identical query twice - half a second to a second each.
 *
 * Calls in flight are shared rather than cached, so a second asker gets the
 * first one's answer, but a call made after a product is added or removed
 * still goes to the server and sees the new figures.
 */
const inFlightInventory = new Map();

const readInventory = (startDate, endDate, products) => {
  const ids = products.map(String);
  /* Sorted, so the same set asked for in a different order is one question. */
  const key = `${startDate}|${endDate}|${[...ids].sort().join(",")}`;

  const already = inFlightInventory.get(key);
  if (already) return already;

  const work = axios
    .get(`${ApiURL}/inventory/filter`, {
      params: { startDate, endDate, products: ids.join(",") },
    })
    .then((res) => res?.data?.stock || [])
    .finally(() => inFlightInventory.delete(key));

  inFlightInventory.set(key, work);
  return work;
};

const labelStyle = {
  color: "#64748B",
  fontWeight: 600,
  fontSize: 12,
  minWidth: 150,
  letterSpacing: "0.01em",
};
const valueStyle = {
  color: "#0F172A",
  fontSize: 13,
  fontWeight: 600,
};

const parseDate = (str) => {
  // console.log("parseDate str error: ", str)
  if (!str) return null; // If date is undefined or null, return null.
  const [day, month, year] = str.split("-"); // Assuming date format is DD-MM-YYYY
  return new Date(`${year}-${month}-${day}`); // Convert to YYYY-MM-DD format for JavaScript Date
};

const formatDateToDDMMYYYY = (date) => {
  if (!date) return null; // If date is null or undefined, return null.
  if (!(date instanceof Date) || isNaN(date)) {
    // console.log("formatDateToDDMMYYYY date:", date);
    return null;
  }
  const day = String(date.getDate()).padStart(2, "0"); // Add leading zero if needed
  const month = String(date.getMonth() + 1).padStart(2, "0"); // Add leading zero if needed
  const year = date.getFullYear();

  return `${day}-${month}-${year}`; // Return in dd-mm-yyyy format
};

const OrderDetails = () => {
  const { id } = useParams();
  const navigate = useNavigate();

  // States for order details
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [addProductLoading, setAddProductLoading] = useState(false);
  const [addPaymentLoading, setAddPaymentLoading] = useState(false);
  const [products, setProducts] = useState([]);
  /* Row being dragged and the row it is hovering over, as positions in
     `products`; plus a flag while the new order is being saved. */
  const [dragFrom, setDragFrom] = useState(null);
  const [dragOverIdx, setDragOverIdx] = useState(null);
  const [savingOrder, setSavingOrder] = useState(false);
  /* Set just before a reorder updates `order`, so the effect that rebuilds
     the product rows skips that one change. That effect puts the page into
     its loading state and refetches stock for every product, which on a
     reorder is both a visible flash and wasted work - the rows are already
     in hand, only their order changed. */
  const skipProductRebuild = useRef(false);
  /* Whether the rows have ever been built. The full-page spinner is for the
     first time only; after that the page is already on screen and blanking
     it to rebuild a table nobody asked to leave is just a delay. */
  const builtOnce = useRef(false);
  const [showRefModal, setShowRefModal] = useState(false);

  // Add Product Modal states
  const [showAdd, setShowAdd] = useState(false);
  const [allProducts, setAllProducts] = useState([]);
  /* Whether allProducts now holds the whole catalogue rather than just this
     order's products, so the narrow fetch never shrinks it back. */
  const [catalogueLoaded, setCatalogueLoaded] = useState(false);
  /* One entry per product picked in the Add Product dialog. Several can be
     added at once, and each carries its own availability and quantity:
     { productId, product, availableStock, qty, loading } */
  const [addRows, setAddRows] = useState([]);
  /* The product being set up right now: chosen, its stock looked up, its
     quantity being typed. Separate from addRows, which is the queue behind
     it, so one product can be added without ever touching that queue. */
  const [pick, setPick] = useState(null);
  /* The colour being typed on the row under edit. */
  const [editColour, setEditColour] = useState("");
  /* productIds ticked in the products table, for deleting several at once. */
  const [selectedProducts, setSelectedProducts] = useState([]);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  // Edit product states
  const [editIdx, setEditIdx] = useState(null);
  const [editQty, setEditQty] = useState(1);
  /* The price while a row is being edited. It belongs to this order alone -
     the product's own price in the catalogue is never touched. */
  const [editPrice, setEditPrice] = useState(0);

  // Refurbishment modal states
  const [refProduct, setRefProduct] = useState("");
  const [refQty, setRefQty] = useState("");
  const [refPrice, setRefPrice] = useState("");
  const [refDamage, setRefDamage] = useState("");
  const [addedRefProducts, setAddedRefProducts] = useState([]);
  const [shippingAddress, setShippingAddress] = useState("");
  const [floorManager, setFloorManager] = useState("");
  const [productDates, setProductDates] = useState({});
  const pdfRef = useRef();
  const [pdfMode, setPdfMode] = useState(false);
  const [productDays, setProductDays] = useState({});
  const [showGenerateModal, setShowGenerateModal] = useState(false);
  const [paymentData, setPaymentData] = useState({
    status: "Online",
    amount: 0,
    mode: "",
    comments: "",
    date: new Date().toLocaleDateString("en-GB").split("/").join("-"),
  });
  const [amountPaid, setAmountPaid] = useState(0)
  const [amountPending, setAmountPending] = useState(0)

  // Add roundOff state
  const [roundOff, setRoundOff] = useState(0);
  const [isEditingRoundOff, setIsEditingRoundOff] = useState(false);

  const [additionalTransportation, setAdditionalTransportation] = useState(0);
  const [isEditingTransport, setIsEditingTransport] = useState(false);
  const [isSavingTransport, setIsSavingTransport] = useState(false);


  const [isEditingManpower, setIsEditingManpower] = useState(false);
  const [manpowerValue, setManpowerValue] = useState(order?.labourecharge || 0);
  const [isSavingManpower, setIsSavingManpower] = useState(false);

  const [currentUser, setCurrentUser] = useState("")

  /**
   * Correct the order address without reopening the update form.
   *
   * The row is patched locally from the value the server echoes back, so the
   * page does not refetch the whole order to show one changed line.
   * Throwing keeps the editor open with the typing still in it.
   */
  const handleSaveAddress = async (address) => {
    try {
      const res = await axios.put(`${ApiURL}/order/updateAddress`, {
        orderId: order?._id,
        address,
      });
      const saved = res?.data?.address ?? address;
      setOrder((prev) => (prev ? { ...prev, Address: saved } : prev));
      toast.success("Address updated");
    } catch (err) {
      console.error("handleSaveAddress error:", err);
      toast.error(
        err?.response?.data?.message || "Failed to update address"
      );
      throw err;
    }
  };

  /**
   * The point of contact - the number the warehouse rings on the day.
   *
   * Its own endpoint rather than updateOrderFields, which coerces every
   * field it is handed with Number() and would refuse a phone number
   * outright. Blank is allowed: a wrong number is worse than none.
   */
  const handleSaveContact = async (inchargePhone) => {
    try {
      const res = await axios.put(`${ApiURL}/order/updateContact`, {
        orderId: order?._id,
        inchargePhone,
      });
      const saved = res?.data?.updatedOrder?.inchargePhone ?? inchargePhone;
      setOrder((prev) => (prev ? { ...prev, inchargePhone: saved } : prev));
      toast.success(
        saved ? "Point of contact updated" : "Point of contact cleared"
      );
    } catch (err) {
      console.error("handleSaveContact error:", err);
      toast.error(
        err?.response?.data?.message || "Failed to update point of contact"
      );
      throw err;
    }
  };

  /**
   * The incharge - the person the point of contact belongs to.
   *
   * Same endpoint as the number: it writes only the keys it is sent, so
   * saving a name here cannot blank the phone that sits beside it. Kept
   * as a separate pencil because the two are edited at different times -
   * the number is set when the order is raised, the name often later.
   */
  const handleSaveInchargeName = async (inchargeName) => {
    try {
      const res = await axios.put(`${ApiURL}/order/updateContact`, {
        orderId: order?._id,
        inchargeName,
      });
      const saved = res?.data?.updatedOrder?.inchargeName ?? inchargeName;
      setOrder((prev) => (prev ? { ...prev, inchargeName: saved } : prev));
      toast.success(saved ? "Incharge name updated" : "Incharge name cleared");
    } catch (err) {
      console.error("handleSaveInchargeName error:", err);
      toast.error(
        err?.response?.data?.message || "Failed to update incharge name"
      );
      throw err;
    }
  };

  /* The order could not be fetched: gone, or not one this account may
     open. Told apart from "still loading" so the screen can say so. */
  const [orderMissing, setOrderMissing] = useState(false);

  const [inventoryRows, setInventoryRows] = useState([]);
  /* The dates the inventory figures were fetched for, shown in the
     breakdown so it is clear which window the numbers cover. */
  const [inventoryRange, setInventoryRange] = useState({ startDate: "", endDate: "" });
  /* The stock row whose quotation breakdown is open, or null. */
  const [underQuotationsRow, setUnderQuotationsRow] = useState(null);
  const [blockedOrdersRow, setBlockedOrdersRow] = useState(null);
  const [inventoryLoading, setInventoryLoading] = useState(false);
  const [inventoryError, setInventoryError] = useState("");

  /**
   * Moves a product row and saves the new order.
   *
   * The stored shape is slots[].products (or a top-level products array on
   * older orders), so the flat table order is translated back into positions
   * within one of those. Only moves inside the same slot are allowed:
   * dropping a row into another slot would change its dates, which is not
   * what dragging a row is asking for.
   *
   * Both the table state and order.slots are updated, because the invoice
   * and PDF read the products back off the order. A failed save puts both
   * back the way they were.
   */
  const handleReorder = async (from, to) => {
    if (from === null || to === null || from === to) return;

    const source = products[from];
    const target = products[to];
    if (!source || !target) return;

    if (source._slotIndex !== target._slotIndex) {
      toast.error("Products can only be reordered within the same slot");
      return;
    }

    const slotIndex = source._slotIndex;

    const nextProducts = [...products];
    const [moved] = nextProducts.splice(from, 1);
    nextProducts.splice(to, 0, moved);

    /* The positions these products should now be read in. */
    const newOrder = nextProducts
      .filter((row) => row._slotIndex === slotIndex)
      .map((row) => row._productIndex);

    const previousProducts = products;
    const previousOrder = order;

    const permute = (arr) => newOrder.map((i) => (arr || [])[i]);
    const nextOrderDoc =
      slotIndex === null
        ? { ...order, products: permute(order?.products) }
        : {
            ...order,
            slots: (order?.slots || []).map((slot, idx) =>
              idx === slotIndex
                ? { ...slot, products: permute(slot.products) }
                : slot
            ),
          };

    /* Renumber, so a second drag before a reload still maps correctly. */
    setProducts(
      nextProducts.map((row, i) =>
        row._slotIndex === slotIndex ? { ...row, _productIndex: i } : row
      )
    );
    skipProductRebuild.current = true;
    setOrder(nextOrderDoc);
    setSavingOrder(true);

    try {
      await axios.put(
        `${ApiURL}/order/reorder-products/${order._id}`,
        { slotIndex, order: newOrder }
      );
      toast.success("Product order saved");
    } catch (err) {
      /* The revert sets both back together, so the rebuild is not needed
         for this change either. */
      skipProductRebuild.current = true;
      setProducts(previousProducts);
      setOrder(previousOrder);
      toast.error(
        err?.response?.data?.error || "Could not save the new order"
      );
    } finally {
      setSavingOrder(false);
    }
  };

  const handleShowGenerateModal = () => setShowGenerateModal(true);
  const handleCloseGenerateModal = () => setShowGenerateModal(false);


  useEffect(() => {
    const fetchCurrentUser = async () => {
      try {
        /* Read the token here rather than once at module scope. This file is
           imported eagerly by App.jsx, so the module is evaluated while the
           login screen is up - before a token exists. A const captured then
           stays the empty string for the whole session, this effect returns
           on the guard below, currentUser never fills, and the Client PDF
           button never renders for anyone. */
        const token = sessionStorage.getItem("token") || "";
        if (!token) {
          setCurrentUser("");
          return;
        }

        const res = await axios.get(`${ApiURL}/admins/permissions`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        const admin = res?.data?.admin;

        if (!admin) {

          setCurrentUser("");


          return;
        }

        setCurrentUser(admin || "");

        // (optional) store role/email too if you want
        sessionStorage.setItem("currentUserEmail", admin?.email || "");
        sessionStorage.setItem("role", admin?.role || "");
      } catch (err) {
        console.error("fetchCurrentUser error:", err?.response?.data || err.message);


        setCurrentUser("");

      }
    };

    fetchCurrentUser();
  }, []);

  const handleRefurbishment = async () => {
    try {
      if (addedRefProducts.length === 0) {
        toast.error("Please add at least one product");
        return;
      }

      const payload = {
        products: addedRefProducts,
        // shippingAddress,
        // floorManager,
        status: "sent",
        orderId: order._id,
      };

      const response = await axios.post(
        `${ApiURL}/refurbishment/create`,
        payload
      );
      if (response.status === 201) {
        toast.success("Refurbishment submitted successfully");
        handleCloseRefModal();
      } else {
        toast.error("Failed to submit refurbishment");
      }
    } catch (error) {
      console.error("Error submitting refurbishment:", error);
      toast.error("Error occurred while adding refurbishment");
    }
  };

  // Fetching filtered inventory for the order details
  // const fetchFilteredInventoryForOrder = async () => {
  //   console.log("order before fetch call: ", order);
  //   console.log("products: ", products);
  //   try {
  //     const response = await axios.get(`${ApiURL}/inventory/filter`, {
  //       params: {
  //         startDate: order?.slots[0].quoteDate,
  //         endDate: order?.slots[0].endDate,
  //         products: order?.slots[0].products.map((p) => p.productId).join(","),
  //       },
  //     });

  //     console.log(`${ApiURL}/inventory/filter: `, response.data.stock);
  //     let filtered = response.data.stock || [];
  //     console.log("filtered: ", filtered);

  //     if (order?.slots?.length && filtered?.length) {
  //       // Loop through each slot in the order
  //       order.slots = order.slots.map((slot) => {
  //         if (slot?.products?.length) {
  //           // Loop through each product in the slot's products
  //           slot.products = slot.products.map((product) => {
  //             const stock = filtered.find(
  //               (item) => item.productId === product.productId
  //             );

  //             // If stock is found, inject availableStock into the product, otherwise default to 0
  //             return {
  //               ...product,
  //               availableStock: stock ? stock.availableStock : 0,
  //             };
  //           });
  //         }
  //         return slot;
  //       });

  //       console.log("order.slots[0].products: ", order.slots[0].products);

  //       // You can also update the top-level `products` if you want
  //       if (order?.products?.length) {
  //         order.products = order.products.map((product) => {
  //           const stock = filtered.find(
  //             (item) => item.productId === product.productId
  //           );

  //           // Update the top-level product with available stock
  //           return {
  //             ...product,
  //             availableStock: stock ? stock.availableStock : 0,
  //           };
  //         });
  //       }

  //       console.log("Updated order with available stock: ", order);
  //     }

  //     // // Directly inject available stock into each product in the order
  //     // if (order?.products?.length && filtered?.length) {
  //     //   order.products = order.products.map((product) => {
  //     //     const stock = filtered.find((item) => item.productId === product.productId);
  //     //     return {
  //     //       ...product,
  //     //       availableStock: stock ? stock.availableStock : 0, // If stock found, add availableStock, else 0
  //     //     };
  //     //   });
  //     //   console.log("order after fetch: ",  order)

  //     //   // Now you can do anything with the updated order object
  //     //   console.log("Updated order with available stock: ", order);
  //     // }

  //     // // Directly inject available stock into each product in the order
  //     // // if (filtered?.length) {
  //     //   const updatedOrder = { ...order };  // Clone the order object

  //     //   updatedOrder.products = updatedOrder.products.map((product) => {
  //     //     const stock = filtered.find((item) => item.productId === product.productId);
  //     //     return {
  //     //       ...product,
  //     //       availableStock: stock ? stock.availableStock : 0, // If stock found, add availableStock, else 0
  //     //     };
  //     //   });

  //     //   // Use `setOrder` to update the state with the modified order
  //     //   setOrder(updatedOrder);

  //     // console.log("Updated order with available stock: ", updatedOrder);
  //     // }
  //   } catch (error) {
  //     console.error("Error fetching inventory for order:", error);
  //   }
  // };

  const fetchFilteredInventoryForOrder = async () => {
    try {
      setInventoryLoading(true);
      setInventoryError("");

      const slot0 = order?.slots?.[0];
      if (!slot0?.quoteDate || !slot0?.endDate) {
        setInventoryRows([]);
        setInventoryError("Slot dates not found.");
        return;
      }

      const productIds = (slot0?.products || [])
        .map((p) => p?.productId)
        .filter(Boolean);

      if (productIds.length === 0) {
        setInventoryRows([]);
        return;
      }

      const stock = await readInventory(
        slot0.quoteDate,
        slot0.endDate,
        productIds
      );

      setInventoryRows(stock);
      setInventoryRange({ startDate: slot0.quoteDate, endDate: slot0.endDate });
    } catch (err) {
      console.error("fetchFilteredInventoryForOrder error:", err);
      setInventoryRows([]);
      setInventoryError(err?.response?.data?.message || "Failed to fetch inventory");
    } finally {
      setInventoryLoading(false);
    }
  };

  // Fetch Order Details
  const fetchOrderDetails = async () => {
    try {
      const res = await axios.get(`${ApiURL}/order/getOrder/${id}`);
      console.log("fetchorder details: ", res.data.order);
      console.log("fetchorder details products only: ", res.data.order.slots[0].products);
      if (res.status === 200) {
        setOrderMissing(false);
        setOrder(res.data.order); // <-- Make sure your backend returns the order details
        setAdditionalTransportation(res.data.order?.additionalTransportation || 0);
      }
    } catch (error) {
      console.error("Error fetching order details:", error);
      /* The record is not there, or this account may not have it - a
         warehouse login is answered 404 for an order that is not
         confirmed. Either way `order` stays null, and without this the
         screen sat on "Loading..." for ever. */
      if (error?.response?.status === 404) setOrderMissing(true);
    }
  };

  /**
   * The product master, as much of it as this screen needs.
   *
   * The whole catalogue is 267 products, 318KB and three and a half seconds,
   * and this page used to fetch all of it on every load to put names and
   * pictures against the handful of products on one order. Now it asks for
   * those few - 7KB, 150ms - and fetches the rest only when the "add product"
   * picker opens, which is the one place that genuinely needs to list
   * everything.
   */
  const fetchProductsByIds = async (ids) => {
    if (!ids.length) return;
    try {
      const res = await axios.get(`${ApiURL}/product/quoteproducts`, {
        params: { ids: ids.join(",") },
      });
      if (res.status === 200) setAllProducts(res.data.QuoteProduct || []);
    } catch (error) {
      console.error("Error fetching this order's products:", error);
    }
  };

  const fetchAllProducts = async () => {
    /* Once, however many times the picker is opened. */
    if (catalogueLoaded) return;
    try {
      const res = await axios.get(`${ApiURL}/product/quoteproducts`);
      if (res.status === 200) {
        setAllProducts(res.data.QuoteProduct || []);
        setCatalogueLoaded(true);
      }
    } catch (error) {
      console.error("Error fetching all products:", error);
    }
  };

  // Fetch order details by id
  // **************previous working
  // useEffect(() => {
  //   const fetchOrderDetails = async () => {
  //     setLoading(true);
  //     try {
  //       const response = await axios.get(`${ApiURL}/order/getOrder/${id}`);
  //       console.log("fetchOrderDetails res data: ", response.data);

  //       if (response.data.order) {
  //         // First, set the order data
  //         setOrder(response.data.order);

  //         let mergedProducts = [];

  //         // Process order slots to merge products
  //         if (
  //           Array.isArray(response.data.order.slots) &&
  //           response.data.order.slots.length > 0
  //         ) {
  //           response.data.order.slots.forEach((slot) => {
  //             if (Array.isArray(slot.products)) {
  //               slot.products.forEach((p) => {
  //                 mergedProducts.push({
  //                   ...p,
  //                   unitPrice: p.total / (p.quantity),
  //                 });
  //               });
  //             }
  //           });
  //         }

  //         // If no products in slots, use products directly from the order
  //         if (
  //           mergedProducts.length === 0 &&
  //           Array.isArray(response.data.order.products) &&
  //           response.data.order.products[0]?.productName
  //         ) {
  //           mergedProducts = response.data.order.products.map((p) => ({
  //             ...p,
  //             unitPrice: p.total / (p.quantity),
  //           }));
  //         }

  //         console.log("mergedProducts: ", mergedProducts)
  //         // Fetch available stock for all products and inject it into the mergedProducts array
  //         const stockMap = await fetchAvailableStockForAllProducts(mergedProducts);

  //         // Merge the stock data with products
  //         const mergedWithStock = mergedProducts.map((prod) => ({
  //           ...prod,
  //           availableStock: stockMap[prod.productId || prod._id] ?? prod.availableStock ?? 0,
  //         }));

  //         // Now, set the products after the order is fully set
  //         setProducts(mergedWithStock);
  //       }
  //     } catch (error) {
  //       console.error("Error fetching order details", error);
  //     }
  //     setLoading(false);
  //   };

  //   fetchOrderDetails();
  // }, [id]);

  useEffect(() => {
    /* A reorder has already set the rows itself; rebuilding them here would
       only flash the loading state and refetch stock for no new reason. */
    if (skipProductRebuild.current) {
      skipProductRebuild.current = false;
      return;
    }

    const fetchOrderDetails = async () => {
      /* Only the first build blanks the page. Every later one - after
         adding a product, deleting one, editing a quantity, taking a
         payment - leaves the screen up and changes the rows underneath. */
      if (!builtOnce.current) setLoading(true);
      try {
        if (order) {
          // First, set the order data
          setOrder(order);

          let mergedProducts = [];

          // Process order slots to merge products
          if (Array.isArray(order.slots) && order.slots.length > 0) {
            order.slots.forEach((slot, slotIndex) => {
              if (Array.isArray(slot.products)) {
                slot.products.forEach((p, productIndex) => {
                  mergedProducts.push({
                    ...p,
                    /* Where this row sits in the stored order, so dragging
                       it can be written back to the right place. */
                    _slotIndex: slotIndex,
                    _productIndex: productIndex,
                    unitPrice: p.total / p.quantity,
                  });
                });
              }
            });
          }

          // If no products in slots, use products directly from the order
          if (
            mergedProducts.length === 0 &&
            Array.isArray(order.products) &&
            order.products[0]?.productName
          ) {
            /* Older orders keep their products at the top level instead of on
               a slot; a null slot index addresses that array. */
            mergedProducts = order.products.map((p, productIndex) => ({
              ...p,
              _slotIndex: null,
              _productIndex: productIndex,
              unitPrice: p.total / p.quantity,
            }));
          }

          console.log("mergedProducts: ", mergedProducts);

          /* The rows go up now, carrying whatever stock figure each product
             already had on screen. Waiting for the stock lookup before
             showing anything is what made adding and deleting a product feel
             slow: the work was done, the answer was known, and the screen
             sat on a spinner for another round trip before admitting it. */
          setProducts((prev) => {
            const known = new Map(
              prev.map((p) => [String(p.productId || p._id), p.availableStock])
            );
            return mergedProducts.map((prod) => ({
              ...prod,
              availableStock:
                known.get(String(prod.productId || prod._id)) ??
                prod.availableStock ??
                0,
            }));
          });
          builtOnce.current = true;
          setLoading(false);

          /* The real figures, patched in behind. Only onto rows that are
             still there - the table may have moved on while this was out. */
          const stockMap = await fetchAvailableStockForAllProducts(
            mergedProducts
          );
          setProducts((prev) =>
            prev.map((prod) => {
              const id = String(prod.productId || prod._id);
              return id in stockMap
                ? { ...prod, availableStock: stockMap[id] }
                : prod;
            })
          );
        }
      } catch (error) {
        console.error("Error fetching order details", error);
      }
      setLoading(false);
    };

    fetchOrderDetails();
  }, [order]);

  // useEffect(() => {
  //   console.log({products})
  // }, [products])

  // useEffect(() => {
  //   fetchAllProducts();
  // }, []);
  // Calculate grand total based on products
  // const grandTotal = products.reduce((sum, p) => sum + Number(p.total || 0), 0);

  // Add Product Modal logic
  const addedProductIds = products.map((p) => String(p.productId || p._id));
  /* Already on the order, or already waiting in the list below - either way
     it is not something to pick again, so it is not offered. That is what
     makes "add one at a time" safe: the same product cannot arrive twice. */
  const availableToAdd = allProducts.filter(
    (p) =>
      !addedProductIds.includes(String(p._id)) &&
      !addRows.some((r) => String(r.productId) === String(p._id))
  );

  // Resolve a display name for a stored product, falling back to the product
  // master when the stored name is missing or was saved as "Unnamed Product".
  const resolveProductName = (prod) => {
    const stored = prod?.productName;
    if (stored && stored.trim() && stored !== "Unnamed Product") return stored;
    const fromMaster = allProducts.find(
      (p) => String(p._id) === String(prod?.productId || prod?._id)
    );
    return (
      fromMaster?.ProductName ||
      fromMaster?.productName ||
      fromMaster?.name ||
      stored ||
      "—"
    );
  };

  const handleShowAdd = () => {
    /* The picker is the one place that needs the whole catalogue. Opened
       first so it is on screen while the list arrives, rather than making the
       button sit dead for a second. */
    setShowAdd(true);
    setAddRows([]);
    setPick(null);
    fetchAllProducts();
  };

  const handleCloseAdd = () => {
    setShowAdd(false);
    setAddRows([]);
    setPick(null);
  };

  /**
   * Availability for one product over the order's slot dates. Asked per
   * product because that is what the endpoint takes; the picks run in
   * parallel so choosing five is no slower than choosing one.
   */
  const fetchAvailability = async (productId) => {
    try {
      const res = await axios.post(
        `${ApiURL}/inventory/product/filter/${productId}`,
        {},
        {
          params: {
            startDate: order?.slots?.[0]?.quoteDate,
            endDate: order?.slots?.[0]?.endDate,
            productId,
          },
        }
      );
      return Number(res.data?.availableStock) || 0;
    } catch (error) {
      console.error("Error fetching product availability:", error);
      return 0;
    }
  };

  /**
   * The dialog's product picker - one product at a time.
   *
   * Picking used to mean ticking any number of products in a menu that then
   * covered the table underneath, so what had been chosen and what stock it
   * had were never on screen together. Now choosing one puts it straight
   * below with its free stock and its quantity in view.
   */
  const handleProductPick = async (option) => {
    if (!option) {
      setPick(null);
      return;
    }
    const id = String(option.value);
    setPick({
      productId: id,
      product: allProducts.find((p) => String(p._id) === String(id)) || null,
      availableStock: 0,
      qty: 1,
      /* Free text, and empty until somebody types one - most lines have no
         colour to state and must not be made to invent one. */
      colour: "",
      loading: true,
    });

    const stock = await fetchAvailability(id);
    /* Only if it is still the same pick - the user may have changed their
       mind while the lookup was out. */
    setPick((prev) =>
      prev && String(prev.productId) === id
        ? {
            ...prev,
            availableStock: stock,
            /* Never offer more than the dates allow. */
            qty: Math.min(Math.max(1, prev.qty || 1), stock || 1),
            loading: false,
          }
        : prev
    );
  };

  const setPickQty = (value) =>
    setPick((prev) => {
      if (!prev) return prev;
      const raw = String(value).replace(/^0+/, "");
      if (raw === "") return { ...prev, qty: "" };
      let qty = Math.max(1, Number(raw) || 1);
      if (prev.availableStock && qty > prev.availableStock)
        qty = prev.availableStock;
      return { ...prev, qty };
    });

  /* Typed as typed. The trim happens once, on the way to the API, so the
     field does not fight the user mid-word. */
  const setPickColour = (value) =>
    setPick((prev) => (prev ? { ...prev, colour: value } : prev));

  /* Moves the pick into the queue so a second product can be chosen. Only
     needed for the second one onwards; Add saves the pick on its own. */
  const commitPick = () => {
    if (!pick || !rowIsReady(pick)) return;
    setAddRows((prev) => [...prev, pick]);
    setPick(null);
  };

  const setRowQty = (productId, value) => {
    setAddRows((prev) =>
      prev.map((r) => {
        if (String(r.productId) !== String(productId)) return r;
        const raw = String(value).replace(/^0+/, "");
        if (raw === "") return { ...r, qty: "" };
        let qty = Math.max(1, Number(raw) || 1);
        if (r.availableStock && qty > r.availableStock) qty = r.availableStock;
        return { ...r, qty };
      })
    );
  };

  const setRowColour = (productId, value) =>
    setAddRows((prev) =>
      prev.map((r) =>
        String(r.productId) === String(productId) ? { ...r, colour: value } : r
      )
    );

  const removeAddRow = (productId) =>
    setAddRows((prev) =>
      prev.filter((r) => String(r.productId) !== String(productId))
    );

  const priceOf = (row) => Number(row?.product?.ProductPrice) || 0;
  const lineTotalOf = (row) => (Number(row?.qty) || 0) * priceOf(row);

  /* A row is ready when it has stock to draw on and a quantity within it. */
  const rowIsReady = (row) =>
    !row.loading &&
    row.availableStock > 0 &&
    Number(row.qty) >= 1 &&
    Number(row.qty) <= row.availableStock;

  const addRowsTotal = addRows.reduce((sum, r) => sum + lineTotalOf(r), 0);

  /* Save the queue plus whatever is still sitting in the picker. Adding one
     product - which is nearly every time - is then pick it, type the
     quantity, press Add; nobody has to work out that "Add to list" comes
     first. */
  const rowsToSave = pick && rowIsReady(pick) ? [...addRows, pick] : addRows;
  const saveReady = rowsToSave.length > 0 && rowsToSave.every(rowIsReady);

  /* Only ticks that still match a row on the table count. A row can leave
     while it is ticked - a single delete, or a refresh after someone else's
     edit - and a count that included it would offer to delete nothing. */
  const selectedProductIds = products
    .map((p) => String(p.productId))
    .filter((id) => selectedProducts.includes(id));

  /* A warehouse login reads this page and changes nothing on it. The API
     refuses the write either way - see middleware/warehouseWrite.js - so
     this only keeps the buttons honest about it. */
  const readOnly = !canEditRecords();

  /* Same gate as the per-row buttons: a cancelled order is not edited here,
     and neither is any order by an account that may only read. */
  const productsLocked =
    bulkDeleting || readOnly || (order && order.orderStatus === "cancelled");

  /* A warehouse login gets no write controls at all - not greyed ones.
     A pencil that cannot be pressed still reads as "this is yours to
     change, and it is broken today", so the add, edit, delete, tick and
     drag affordances are left out of the markup entirely. The values
     themselves stay on screen: the warehouse is here to read the order.
     pdfMode drops them for its own reason, which is why they share a
     flag rather than each testing both. */
  const showWriteControls = !pdfMode && !readOnly;
  /**
   * Adds every product picked.
   *
   * The endpoint takes one product per call and rewrites the order each
   * time, so the calls go one after another rather than at once - firing
   * them together would have each overwrite the last. A call that fails
   * does not stop the rest, and the result says exactly how many landed.
   */
  /**
   * @param {Array} [rowsArg] which rows to save. Passed in so a product still
   *   sitting in the picker - chosen, quantity set, but not yet pushed into
   *   the list with "Add to list" - is saved too. Pressing Add with something
   *   visibly selected and having it quietly ignored is exactly the confusion
   *   this dialog was reported for.
   */
  const handleAddProduct = async (rowsArg) => {
    const rows = Array.isArray(rowsArg) && rowsArg.length ? rowsArg : addRows;
    if (!rows.length || !rows.every(rowIsReady)) return;

    const slot = order?.slots?.[0] || {};
    setAddProductLoading(true);

    const failed = [];
    let added = 0;
    /* Where the line reached besides the order. 114 of the orders came from
       a quotation that is no longer there, so this cannot be assumed. */
    let reachedQuotation = 0;
    let reachedEnquiry = 0;

    for (const row of rows) {
      try {
        const response = await axios.put(
          `${ApiURL}/order/addNewProductToOrderById/${order._id}`,
          {
            productId: row.product._id,
            productName: row.product.ProductName,
            unitPrice: Number(row.product.ProductPrice),
            quantity: Number(row.qty) || 1,
            quoteDate: slot.quoteDate,
            endDate: slot.endDate,
            isNewProduct: true,
            productQuoteDate: slot.quoteDate,
            productEndDate: slot.endDate,
            productSlot: "Slot 1: 7:00 AM to 11:00 PM",
            colour: String(row.colour || "").trim(),
          }
        );
        if (response.status === 200) {
          added += 1;
          const where = response.data?.propagated;
          if (where?.quotation === "added") reachedQuotation += 1;
          if (where?.enquiry === "added") reachedEnquiry += 1;
        } else failed.push(row.product?.ProductName || "a product");
      } catch (error) {
        console.error("Error adding product:", error?.message);
        failed.push(row.product?.ProductName || "a product");
      }
    }

    /* The dialog goes now. Keeping it up through the refresh was most of
       what made adding a product feel slow - the work was already done. */
    setShowAdd(false);
    setAddRows([]);
    setPick(null);

    try {
      await fetchOrderDetails();
    } catch (e) {
      console.error("Error refreshing the order:", e?.message);
    }

    if (added) {
      const what = added === 1 ? "Product added" : `${added} products added`;

      /* Named rather than implied: the line going onto the quotation and the
         enquiry too is the point of the change, and when it cannot - the
         quotation was deleted, or there was never an enquiry - saying so
         beats letting the other screens look out of date for no reason. */
      const also = [];
      if (reachedQuotation === added) also.push("quotation");
      if (reachedEnquiry === added) also.push("enquiry");

      if (also.length === 2) {
        toast.success(`${what} to the order, quotation and enquiry`);
      } else if (also.length === 1) {
        toast.success(`${what} to the order and ${also[0]}`);
      } else {
        toast.success(
          `${what} to this order only - no quotation or enquiry is linked to it`
        );
      }
    }
    if (failed.length) {
      toast.error(`Could not add: ${failed.join(", ")}`);
    }

    setAddProductLoading(false);
  };


  // Edit product logic
  const handleEdit = (idx, qty, price, colour) => {
    setEditIdx(idx);
    setEditQty(qty);
    setEditPrice(Number(price) || 0);
    setEditColour(colour || "");
  };

  const handleEditSave = async (idx) => {
    // Ensure the quantity is valid based on the available stock
    const availableStock = products[idx].availableStock;
    const currentQuantity = products[idx].quantity;
    console.log("order: ", order);
    console.log("availableStock: ", availableStock);
    console.log("currentQuantity: ", currentQuantity);
    console.log("editQty: ", editQty);

    if (editQty < 1 || editQty > (availableStock + currentQuantity || 1)) {
      toast.error("Quantity must be between 1 and available stock!!!");
      return;
    }

    const productObj = allProducts.find(
      (p) => String(p._id) === String(order.slots[0].products[idx].productId)
    );

    // console.log(`productObj edited: `, productObj);
    // console.log("productDates.productSlot: ", productDates.productSlot);

    try {
      // Send the updated quantity to the backend for processing
      // console.log("productDates: ", productDates);
      // Sample logic to create the response object
      const productId = order.slots[0].products[idx].productId; // The product ID being updated
      // const editQty = 5; // New quantity value (for example)
      // const editQty = order.slots[0].products[idx].; // New quantity value (for example)
      const productSlot =
        productDates[order.slots[0].products[idx].productId]?.productSlot ||
        order.slots[0].products[idx].productSlot;
      const productQuoteDate = formatDateToDDMMYYYY(
        productDates[order.slots[0].products[idx].productId]
          ?.productQuoteDate || order.slots[0].quoteDate
      );
      const productEndDate = formatDateToDDMMYYYY(
        productDates[order.slots[0].products[idx].productId]?.productEndDate ||
        order.slots[0].endDate
      );

      const responseObj = {
        productId, // The ID of the product being updated
        quantity: editQty, // The new quantity
        quoteDate: order.slots[0].quoteDate, // Start date of the slot
        endDate: order.slots[0].endDate, // End date of the slot
        productSlot, // Slot information
        productQuoteDate, // Quote date for the product
        productEndDate, // End date for the product
      };

      console.log("Generated response object:", responseObj);

      const response = await axios.put(
        `${ApiURL}/order/updateExistingOrderById/${order._id}`,
        {
          productId: order.slots[0].products[idx].productId, // The ID of the product being updated
          /* This order's own price for the line. The catalogue is not
             touched: every other order keeps the price it agreed. */
          productPrice:
            editPrice === "" ? undefined : Number(editPrice),
          quantity: editQty, // The new quantity
          quoteDate: order.slots[0].quoteDate, // Start date of the slot
          endDate: order.slots[0].endDate, // End date of the slot
          productQuoteDate: productQuoteDate || order.slots[0].products[idx]?.productQuoteDate || order.slots[0].quoteDate,
          productEndDate: productEndDate || order.slots[0].products[idx]?.productEndDate || order.slots[0].endDate,
          productSlot, // Slot information
          colour: String(editColour || "").trim(),
        }
      );

      if (response.status === 200) {
        // const updatedAvailableStock = response.data.availableStock; // Get the latest available stock
        // order.slots[0].products[idx].availableStock=
        fetchOrderDetails();

        // Update the products state with the new quantity and total
        setProducts((prev) =>
          prev.map((prod, i) =>
            i === idx
              ? {
                ...prod,
                quantity: editQty, // Set the updated quantity
                colour: String(editColour || "").trim(),
                productPrice: editPrice === "" ? prod.productPrice : Number(editPrice),
                total:
                  editQty *
                  (editPrice === "" ? Number(prod.productPrice) || 0 : Number(editPrice)) *
                  (Number(prod.days) || 1),
              }
              : prod
          )
        );

        toast.success("Quantity updated successfully!");
      } else {
        // If the response is not successful, show an error
        toast.error("Failed to update order. Please try again.");
      }
    } catch (error) {
      // Handle any errors during the Axios request
      console.error("Error updating order:", error);
      toast.error(error?.response?.data?.message || "An error occurred while updating the order.");
    }

    // Reset the editing state after successful update
    setEditIdx(null);
    setEditQty(1);
    setEditPrice(0);
  };

  // // Delete product logic
  // const handleDelete = (idx) => {
  //   if (!window.confirm("Delete this product?")) return;
  //   setProducts((prev) => prev.filter((_, i) => i !== idx));
  // };

  /**
   * One product off this order.
   *
   * Split out of the handler so deleting a selection is the same request
   * repeated, not a second code path that could drift from this one. Returns
   * where the line was also removed from, or null if the request failed; the
   * caller refreshes and reports.
   */
  const deleteOneProduct = async (product) => {
    try {
      const response = await axios.delete(
        `${ApiURL}/order/deleteProductInOrderById/${order._id}`,
        {
          data: {
            productId: product.productId,
            quantity: product.quantity,
            quoteDate: order.slots[0].quoteDate,
            endDate: order.slots[0].endDate,
          },
        }
      );
      if (response.status !== 200) return null;
      return response.data?.propagated || {};
    } catch (error) {
      console.error("Error deleting product:", error);
      return null;
    }
  };

  /* "removed from the order, quotation and enquiry" - but only naming the
     ones it actually reached. An order whose quotation is gone cannot have
     the line taken off one, and the toast should not pretend it did. */
  const removedFromText = (what, alsoQuotation, alsoEnquiry) => {
    const also = [];
    if (alsoQuotation) also.push("quotation");
    if (alsoEnquiry) also.push("enquiry");
    if (also.length === 2) return what + " removed from the order, quotation and enquiry";
    if (also.length === 1) return what + " removed from the order and " + also[0];
    return what + " removed from this order only";
  };

  const handleDelete = async (idx) => {
    const product = order.slots[0].products[idx]; // Get the product to delete

    const confirmDelete = window.confirm(
      "Are you sure you want to delete this product?"
    );
    if (!confirmDelete) return; // If user cancels, do nothing

    /* Off the table now, not in a second's time. The request runs behind it
       and the row only comes back if the server refuses - which is the right
       way round, because it almost never does. */
    setProducts((prev) =>
      prev.filter((p) => String(p.productId) !== String(product.productId))
    );
    setSelectedProducts((prev) =>
      prev.filter((id) => String(id) !== String(product.productId))
    );

    const where = await deleteOneProduct(product);
    if (!where) {
      toast.error("Failed to delete product. Please try again.");
      /* Puts the row - and the totals - back to whatever the server has. */
      await fetchOrderDetails();
      return;
    }

    /* The row has already gone. This is for the totals, and it no longer
       holds anything up: the page stays on screen while it runs. */
    await fetchOrderDetails();

    toast.success(
      removedFromText(
        "Product",
        where.quotation === "removed",
        where.enquiry === "removed"
      )
    );
  };

  /**
   * Every ticked product, taken off one at a time.
   *
   * The endpoint rewrites the whole order on each call, so these cannot be
   * fired together - two at once and the second would overwrite the first,
   * putting a deleted product back. One after another, and a failure stops
   * nothing: the rest still go, and the toast says which did not.
   */
  const handleDeleteSelectedProducts = async () => {
    /* Read off the order now, before anything is deleted: the list shifts
       under us as each call lands. */
    const chosen = (order?.slots?.[0]?.products || []).filter((p) =>
      selectedProducts.includes(String(p.productId))
    );
    if (!chosen.length) return;

    const what =
      chosen.length === 1
        ? "Are you sure you want to delete this product?"
        : "Delete these " + chosen.length + " products from the order?";
    if (!window.confirm(what)) return;

    setBulkDeleting(true);

    const failed = [];
    const done = [];
    let reachedQuotation = 0;
    let reachedEnquiry = 0;

    for (const product of chosen) {
      const where = await deleteOneProduct(product);
      if (!where) {
        failed.push(resolveProductName(product));
        continue;
      }
      done.push(String(product.productId));
      if (where.quotation === "removed") reachedQuotation += 1;
      if (where.enquiry === "removed") reachedEnquiry += 1;
      /* Each row leaves as its own request lands, so a selection of five
         empties out in front of the user instead of all at once at the end. */
      setProducts((prev) =>
        prev.filter((p) => String(p.productId) !== String(product.productId))
      );
    }

    /* One refresh for the totals, after the rows have already gone. */
    try {
      await fetchOrderDetails();
    } catch (e) {
      console.error("Error refreshing the order:", e?.message);
    }

    /* Only the ones that actually went lose their tick, so a failure stays
       selected and can be tried again. */
    setSelectedProducts((prev) => prev.filter((id) => !done.includes(String(id))));

    if (done.length) {
      toast.success(
        removedFromText(
          done.length === 1 ? "Product" : done.length + " products",
          reachedQuotation === done.length,
          reachedEnquiry === done.length
        )
      );
    }
    if (failed.length) {
      toast.error("Could not delete: " + failed.join(", "));
    }

    setBulkDeleting(false);
  };

  const toggleProductSelected = (productId) => {
    const id = String(productId);
    setSelectedProducts((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  /* Ticks everything, or clears it if everything is already ticked. */
  const toggleAllProductsSelected = () =>
    setSelectedProducts((prev) =>
      prev.length === products.length
        ? []
        : products.map((p) => String(p.productId))
    );

  // Refurbishment modal handlers
  const handleAddRefProduct = () => {
    if (!refProduct || !refQty || !refPrice) return;
    console.log("refProduct :", refProduct);
    console.log("refQTy :", refQty);
    console.log("refPrice :", refPrice);
    setAddedRefProducts((prev) => [
      ...prev,
      {
        productName: refProduct,
        quantity: Number(refQty),
        price: refPrice,
        damage: refDamage,
      },
    ]);
    setRefProduct("");
    setRefQty("");
    setRefPrice("");
    setRefDamage("");
  };

  const handleCloseRefModal = () => {
    setShowRefModal(false);
    setRefProduct("");
    setRefQty("");
    setRefPrice("");
    setRefDamage("");
    setAddedRefProducts([]);
    setShippingAddress("");
    setFloorManager("");
  };

  const fetchAvailableStockForAllProducts = async (products) => {
    const productIds = Array.from(
      new Set(products?.map((prod) => prod.productId || prod._id))
    );
    if (productIds.length === 0) return {};

    try {
      const stock = await readInventory(
        order?.slots?.[0]?.quoteDate,
        order?.slots?.[0]?.endDate,
        productIds
      );
      // stock is [{ productId, availableStock }]
      const stockMap = {};
      stock.forEach((item) => {
        stockMap[item.productId] = item.availableStock;
      });
      return stockMap;
    } catch (error) {
      console.error("Error fetching available stock for all products:", error);
      return {};
    }
  };

  /* getRefurbishmentByOrderId used to live here. It fetched this order's
     refurbishment on every load, put it in state - and nothing ever read that
     state, so the request bought nothing and, for the great majority of
     orders that have never been refurbished, logged a 404 while doing it.
     The endpoint itself now answers an empty record instead of a 404; if this
     page should actually show refurbishment, that is a new feature rather
     than a call to restore. */

  useEffect(() => {
    if (order?.slots) {
      const daysObj = {};
      order.slots.forEach((slot) => {
        slot.products.forEach((item) => {
          const quoteDate = item.productQuoteDate;
          const endDate = item.productEndDate;
          if (quoteDate && endDate) {
            const start = parseDate(quoteDate);
            const end = parseDate(endDate);
            const days = Math.floor((end - start) / (1000 * 60 * 60 * 24)) + 1;
            daysObj[item.productId] = days >= 1 ? days : 1;
          }
        });
      });
      setProductDays(daysObj);
    }
  }, [order]); // Re-run the effect whenever order changes

  const calculateGrandTotal = (order) => {
    // const productTotal = (order?.slots[0]?.products || []).reduce((sum, item) => {
    //   // console.log("item: ", item);
    //   const days = productDays[item.productId] || 1; // Get days for each product
    //   return sum + (item.total || 0); // Multiply total by days for each product
    // }, 0);

    products.forEach((prod, idx) => {
      console.log(`calculateGrandTotal prods: `, products);

      if (idx === 0) console.log("prod order:", prod);
      let days = 1;
      const quoteDate = prod.productQuoteDate || slot.quoteDate;
      const endDate = prod.productEndDate || slot.endDate;

      if (quoteDate && endDate) {
        const start =
          quoteDate instanceof Date
            ? quoteDate
            : parseDate(quoteDate);
        const end =
          endDate instanceof Date ? endDate : parseDate(endDate);
        days =
          Math.floor((end - start) / (1000 * 60 * 60 * 24)) + 1;
        if (isNaN(days) || days < 1) days = 1;
      }

      const price = prod.productPrice || 0;
      prod.days = days;
      prod.productTotal = price * days * prod.quantity;
      console.log(`${prod.productName} productTotal: ${prod.productTotal}`)

      if (idx === 0) console.log("date difference fr prod.prodname: ", prod.productName, days);
    })

    const allProductsTotal = products.reduce((sum, prod) => sum + (prod.productTotal || 0), 0)

    // console.log("order.slots.prods: ", order.slots[0].products)
    // console.log("productTotal: ", productTotal)

    const labour = order.labourecharge || 0;
    const transport = order.transportcharge || 0;
    const discountPercent = order.discount || 0;
    const refurbishmentAmount = order.refurbishmentAmount || 0;
    const gstPercent = order.GST || 0;
    const additionalTransportation = order.additionalTransportation || 0;
    // const adjustments = order.adjustments || 0;

    // const subtotal = productTotal + labour + transport - adjustments;
    const discountAmount = (allProductsTotal * discountPercent) / 100;
    const totalBeforeCharges = allProductsTotal - discountAmount;
    const totalAfterCharges = totalBeforeCharges + labour + transport + refurbishmentAmount + additionalTransportation;
    const gstAmount = ((totalAfterCharges) * gstPercent) / 100;
    const grandTotal = Math.round(totalAfterCharges + gstAmount);



    // return Math.round(totalAfterCharges + gstAmount);
    return {
      grandTotal,
      discountAmount,
      totalBeforeCharges,
      totalAfterCharges,
      gstAmount,
      allProductsTotal,
    };

  };

  const {
    grandTotal,
    discountAmount,
    totalBeforeCharges,
    totalAfterCharges,
    gstAmount,
    allProductsTotal,
  } = order ? calculateGrandTotal(order) : {};


  useEffect(() => {
    // const paid = order?.payments.reduce((acc, curr) => acc + curr?.advancedAmount, 0)
    const paid = (order?.payments || []).reduce((acc, curr) => acc + curr?.advancedAmount, 0);
    setAmountPaid(paid)

    if (order?.roundOff !== 0) {
      console.log(`order?.roundOff === 0: `, order?.roundOff);
      const pending = grandTotal - order?.roundOff - paid
      setAmountPending(pending)
    } else {
      console.log(`order?.grandTotal === 0: `, grandTotal);
      const pending = grandTotal - paid
      setAmountPending(pending)
    }
  }, [order, grandTotal])

  useEffect(() => {
    fetchOrderDetails();
  }, []);

  /* The ids as one string, so the effect below re-runs when the order's
     products actually change rather than on every new order object. */
  const orderProductIds = useMemo(() => {
    const ids = new Set();
    (order?.slots || []).forEach((slot) =>
      (slot?.products || []).forEach((p) => {
        if (p?.productId) ids.add(String(p.productId));
      })
    );
    return [...ids].sort().join(",");
  }, [order]);

  useEffect(() => {
    if (!orderProductIds || catalogueLoaded) return;
    fetchProductsByIds(orderProductIds.split(","));
  }, [orderProductIds, catalogueLoaded]);

  useEffect(() => {
    fetchAvailableStockForAllProducts();
  }, [products]);

  useEffect(() => {
    if (order) {
      fetchFilteredInventoryForOrder();
    }
  }, [order]);

  useEffect(() => {
    if (order) {
      setRoundOff(order.roundOff || 0);
    }
  }, [order]);

  const navigateToDetails = (_id) => {
    // Navigate to the next page and pass the `_id` in state
    navigate("/invoice", { state: { id: _id } });
  };

  const handleDateChange = (productId, dateType, date, productData) => {
    console.log({ productId, dateType, date, productData });
    // Update the productDates state with the new date and slot value
    setProductDates((prev) => ({
      ...prev,
      [productId]: {
        ...prev[productId],
        [dateType]: date,
        productData,
      },
    }));
  };

  // console.log("productDates: ", productDates);

  const handleCancelOrder = async () => {
    if (!window.confirm("Are you sure you want to cancel this order?")) return;
    try {
      const res = await axios.post(`${ApiURL}/order/cancel-slot`, {
        orderId: order._id,
      });
      if (res.status === 200) {
        setOrder(res.data.order); // <-- Make sure your backend returns the order details
      }
    } catch (error) {
      console.error("Error fetching order details:", error);
    }
  };

  const handleDownloadPDF = async () => {
    // Navigate to dedicated Order Sheet view with prepared data
    if (!order) return;
    const derivedItems = (order?.slots?.[0]?.products || []).map((p) => {
      // derive days from per-product dates
      let days = 1;
      const start = parseDate(p.productQuoteDate);
      const end = parseDate(p.productEndDate);
      if (start && end) {
        const diff = Math.floor((end - start) / (1000 * 60 * 60 * 24)) + 1;
        days = isNaN(diff) || diff < 1 ? 1 : diff;
      }
      return {
        productId: p.productId,
        productName: p.productName,
        productSlot: p.productSlot || order?.slots?.[0]?.quoteTime,
        image: p.ProductIcon,
        // pricePerUnit: Number((p.total || 0) / (p.quantity || 1)) || 0,
        quantity: p.quantity,
        days,
        // amount: Number((p.total || 0) / (p.quantity || 1)) || 0,    
      };
    });
    navigate(`/order-sheet/${order._id}`, { state: { order, items: derivedItems, productDates } });
  };

  const handlePaymentInputChange = async (e) => {
    // const numericValue = parseFloat(value) || 0;
    // const maxAmount = parseFloat(quotation?.finalTotal) || 0;
    // const finalValue = Math.min(numericValue, maxAmount);

    // setPaymentData((prev) => ({ ...prev, amount: e.target.value }))

    console.log(`paymentData: `, paymentData);
    const { name, value } = e.target;

    if (name === 'amount') {
      console.log(`changing amount: `, paymentData.amount);
      const numericValue = parseFloat(value) || 0;
      const maxAmount = parseFloat(amountPending) || 0;
      const finalValue = Math.min(numericValue, maxAmount);
      console.log(`grandTotal: `, grandTotal);
      console.log(`numericValue: `, numericValue);
      console.log(`finalValue: `, finalValue);
      setPaymentData((prev) => ({ ...prev, amount: finalValue.toString() }));
    } else {
      setPaymentData((prev) => ({ ...prev, [name]: value }));
    }
  }

  const handleAddPayment = async () => {

    // if (!paymentData.amount || paymentData.amount === '' || paymentData.amount === '0' || paymentData.amount === 0) {
    //   console.log(`typeof payment.amount `, typeof paymentData.amount);
    //   toast.error("Amount cannot be empty or zero")
    //   return
    // } else if (!paymentData.mode) {
    //   toast.error("Please select a payment mode")
    //   return
    // }
    if (!paymentData.amount || paymentData.amount === '' || paymentData.amount === '0' || paymentData.amount === 0) {
      console.log(`typeof payment.amount `, typeof paymentData.amount);
      toast.error("Amount cannot be empty or zero")
      return
    } else if (paymentData.amount > order?.GrandTotal) {
      toast.error(`Max allowed to be paid is: ${money(order?.GrandTotal)}`)
      return
    }

    if (paymentData.status === 'Online' && (!paymentData.mode)) {
      toast.error("Please enter a payment mode")
      return
    }

    // toast.success(`executed total: Rs. ${order?.GrandTotal}`)
    // return

    setAddPaymentLoading(true)

    try {
      // First, make the API call to fetch payment data
      const orderDetails = {
        quotationId: order?.quoteId,
        totalAmount: order?.GrandTotal,
        advancedAmount: paymentData.amount,
        paymentMode: paymentData.status, // Send selected payment mode
        paymentRemarks:
          paymentData.status === "Offline" ? "cash" : paymentData.mode,
        comment: paymentData.comments,
        status: "Completed",
      };

      // Make the POST request to add payment
      const response = await axios.post(`${ApiURL}/payment/`, orderDetails);

      // // If the API call is successful, update the payment data state
      if (response.status === 200) {
        console.log("payment successful: ", response.data);
        toast.success("payment added successfully!");
        /* Read the order again rather than reloading the browser - the paid
           amount and the balance on this screen come off the order, and that
           is the only thing the payment changed. */
        await fetchOrderDetails();
      }
      console.log("payment details: ", orderDetails);
    } catch (error) {
      console.error("Error fetching payment data:", error);
      // Optionally handle any errors that occur during the API request
    } finally {
      handleCloseGenerateModal();
      setAddPaymentLoading(false);
    }
  };

  const handleGoToOrderInvoice = () => {
    try {
      if (!order?._id) return;
      navigate(`/order-pdf/${order._id}`);
    } catch (e) {
      console.error(e);
    }
  };


  const handleRoundOffChange = (e) => {
    const value = parseInt(e.target.value) || 0;
    setRoundOff(value);
  };

  const handleSaveRoundOff = async () => {
    try {
      const response = await axios.put(`${ApiURL}/order/updateOrderFields`, {
        orderId: order._id,
        roundOff,
      });

      if (response.status === 200) {
        toast.success("RoundOff updated successfully");
        setIsEditingRoundOff(false);
        // Update order state with new roundOff value
        setOrder(prev => ({
          ...prev,
          roundOff
        }));
      } else {
        toast.error("Failed to update roundOff");
      }
    } catch (error) {
      console.error("Error updating roundOff:", error);
      toast.error("Error occurred while updating roundOff");
    }
  };

  const handleCancelRoundOff = () => {
    setRoundOff(order.roundOff || 0);
    setIsEditingRoundOff(false);
  };

  const handleTransportChange = (e) => {
    const value = parseInt(e.target.value) || 0;
    setAdditionalTransportation(value);
  };

  const handleSaveManpower = async () => {
    try {
      setIsSavingManpower(true);

      const res = await axios.put(`${ApiURL}/order/updateOrderFields`, {
        orderId: order._id,
        labourecharge: Number(manpowerValue) || 0, // manpower field in schema
      });

      setOrder(res.data.updatedOrder);
      setIsEditingManpower(false);
    } catch (err) {
      console.error("Error updating manpower:", err);
    } finally {
      setIsSavingManpower(false);
    }
  };

  const handleSaveTransport = async () => {
    try {
      setIsSavingTransport(true);

      const res = await axios.put(`${ApiURL}/order/updateOrderFields`, {
        orderId: order._id,
        additionalTransportation: Number(additionalTransportation) || 0,
      });

      toast.success("Transportation charge updated successfully!");
      setIsEditingTransport(false);
      setOrder(res.data.updatedOrder);
    } catch (error) {
      console.error("Error updating transport:", error);
      toast.error("Error occurred while updating transportation charge");
    } finally {
      setIsSavingTransport(false);
    }
  };
  const handleCancelTransportEdit = () => {
    setAdditionalTransportation(order.additionalTransportation || 0);
    setIsEditingTransport(false);
  };



  if (loading) {
    return (
      <Container className="my-5 text-center">
        <Spinner animation="border" />
      </Container>
    );
  }

  if (!order) {
    if (orderMissing) {
      return (
        <div className="p-4">
          <h5 className="mb-2">Order not found</h5>
          <p className="text-muted mb-3">
            This order is not available. It may have been removed, or your
            account may not have access to it.
          </p>
          <Button variant="outline-dark" size="sm" onClick={() => navigate("/orders")}>
            Back to Orders
          </Button>
        </div>
      );
    }
    return <div>Loading...</div>;
  }

  const deliveryDismantleSlots = [
    "Select Slots",
    "Slot 1: 7:00 AM to 11:00 PM",
    "Slot 2: 11:00 PM to 11:45 PM",
    "Slot 3: 7:30 AM to 4:00 PM",
    "Slot 4: 2:45 PM to 11:45 PM",
  ];

  return (
    <Container fluid className="px-0 qd od">
      <div ref={pdfRef}>
        {/* ---- Breadcrumb ---- */}
        {!pdfMode && (
          <nav className="qd-crumbs" aria-label="Breadcrumb">
            <Link to="/dashboard" aria-label="Dashboard">
              <FaHome />
            </Link>
            <FaChevronRight />
            <Link to="/orders">Orders</Link>
            <FaChevronRight />
            <span>Details</span>
          </nav>
        )}

        {/* ---- Title row ---- */}
        <div className="qd-head">
          <div className="qd-head__text">
            <div className="qd-head__line">
              <h1 className="qd-head__title">Order Details</h1>
              <span
                className={`eq-pill ${
                  order?.orderStatus === "Confirm" ? "is-quoted" : "is-open"
                }`}
              >
                {order?.orderStatus || "\u2014"}
              </span>
            </div>
            <p className="qd-head__meta">
              {order?.clientName || "Order"}
              {order?.createdAt
                ? "  \u00B7  Placed on " +
                  moment(order.createdAt).format("DD MMM YYYY, hh:mm A")
                : ""}
            </p>
          </div>

          {!pdfMode && (
            <div className="qd-head__actions">
              <BusyButton className="eq-ghost" onClick={handleDownloadPDF}>
                <FaFilePdf /> PDF
              </BusyButton>
              {currentUser?.role === "superAdmin" && (
                <Button
                  className="eq-primary"
                  onClick={handleGoToOrderInvoice}
                  disabled={order && order.orderStatus === "cancelled"}
                >
                  <FaFileInvoiceDollar /> Client PDF
                </Button>
              )}
            </div>
          )}
        </div>

        {/* ---- Client + event window ---- */}
        <div className="qd-top">
          <Card className="qd-client">
            <Card.Body>
              <span className="od-client__avatar">
                {String(order?.clientName || "?")
                  .trim()
                  .charAt(0)
                  .toUpperCase() || "?"}
              </span>
              <div className="qd-client__text">
                <h2 className="qd-client__name">
                  {(order?.clientName || "Unnamed client").toUpperCase()}
                </h2>
                <ul className="qd-client__meta">
                  {order?.clientNo ? (
                    <li>
                      <FaPhoneAlt /> {order.clientNo}
                    </li>
                  ) : null}
                  {order?.executivename ? (
                    <li>
                      <FaUserTie /> {order.executivename}
                    </li>
                  ) : null}
                  {order?.Address ? (
                    <li>
                      <FaMapMarkerAlt /> {order.Address}
                    </li>
                  ) : null}
                </ul>
              </div>
            </Card.Body>
          </Card>

          <Card className="qd-stage od-event">
            <Card.Body>
              <span className="od-pane__title">
                <FaRegCalendarAlt /> Event Window
              </span>
              {order?.slots?.length ? (
                <ul className="od-slots">
                  {order.slots.map((slot, i) => (
                    <li key={i}>
                      <span className="od-slots__dates">
                        {slot.quoteDate || "\u2014"}
                        {slot.endDate && slot.endDate !== slot.quoteDate
                          ? " \u2192 " + slot.endDate
                          : ""}
                      </span>
                      {slot.quoteTime ? (
                        <span className="od-slots__time">
                          <FaClock /> {slot.quoteTime}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="qc-empty">No slot dates on this order.</p>
              )}
            </Card.Body>
          </Card>
        </div>

        <Card className="shadow-sm mb-4 qd-card">
          <Card.Body>
            <div className="od-split">
              <div className="od-pane">
                <span className="od-pane__title">
                  <FaUserTie /> Order Information
                </span>                <div className="mb-1" style={{ display: "flex", gap: "10px" }}>
                  <span style={labelStyle}>Client Id:</span>
                  <span style={valueStyle}>{order.clientId}</span>
                </div>
                <div className="mb-1" style={{ display: "flex", gap: "10px" }}>
                  <span style={labelStyle}>Company Name: </span>
                  <span style={valueStyle}>{order.clientName}</span>
                </div>
                <div className="mb-1" style={{ display: "flex", gap: "10px" }}>
                  <span style={labelStyle}>Phone No: </span>
                  <span style={valueStyle}>{order.clientNo}</span>
                </div>
                <div className="mb-1" style={{ display: "flex", gap: "10px" }}>
                  <span style={labelStyle}>Executive Name: </span>
                  <span style={valueStyle}>{order.executivename}</span>
                </div>
                {/* <div className="mb-1" style={{ display: "flex", gap: "10px" }}>
                  <span style={labelStyle}>Address: </span>
                  <span style={valueStyle}>{order.placeaddress}</span>
                </div> */}
                {!pdfMode && (
                  <div className="mb-1" style={{ display: "flex", gap: "10px" }}>
                    <span style={labelStyle}>Order Status: </span>
                    <span
                      style={{ ...valueStyle, color: order.orderStatus === "Confirm" ? "#1dbf73" : "#E53935", fontWeight: 600 }}
                    >
                      {order.orderStatus}
                    </span>
                  </div>
                )}
                <div className="mb-1" style={{ display: "flex", gap: "10px" }}>
                  <span style={labelStyle}>Venue address:</span>
                  <span style={valueStyle}>
                    <AddressEdit
                      value={order.Address || ""}
                      onSave={handleSaveAddress}
                      disabled={
                        pdfMode || readOnly || order?.orderStatus === "cancelled"
                      }
                    />
                  </span>
                </div>
                {/* The number the warehouse rings on the day. Shown to
                    every role - it is a phone number, not a figure - and
                    the pencil adds one that was never set as readily as it
                    corrects one that was. */}
                <div className="mb-1" style={{ display: "flex", gap: "10px" }}>
                  <span style={labelStyle}>Point of Contact:</span>
                  <span style={valueStyle}>
                    <AddressEdit
                      value={order.inchargePhone || ""}
                      onSave={handleSaveContact}
                      disabled={
                        pdfMode || readOnly || order?.orderStatus === "cancelled"
                      }
                      placeholder="Not set"
                      label="point of contact"
                      inputPlaceholder="Phone number"
                      maxLength={60}
                      allowEmpty
                    />
                  </span>
                </div>
                {/* Who that number belongs to. The order sheet has
                    printed an "Incharge Name" all along, so this is the
                    field that fills it rather than a new idea. Shown to
                    every role for the same reason as the number. */}
                <div className="mb-1" style={{ display: "flex", gap: "10px" }}>
                  <span style={labelStyle}>Incharge Name:</span>
                  <span style={valueStyle}>
                    <AddressEdit
                      value={order.inchargeName || ""}
                      onSave={handleSaveInchargeName}
                      disabled={
                        pdfMode || readOnly || order?.orderStatus === "cancelled"
                      }
                      placeholder="Not set"
                      label="incharge name"
                      inputPlaceholder="Name of the person to contact"
                      maxLength={120}
                      allowEmpty
                    />
                  </span>
                </div>
              </div>

              <div className="od-pane od-pane--cost">
                <span className="od-pane__title">
                  <FaRupeeSign /> Cost Summary
                </span>
                {/* The quotation page calls the lines before any charge
                    "Total amount", and this page called the same thing
                    "Sub total" while using "Total" for what the quotation
                    calls "Sub-Total" - the two screens meant the opposite
                    thing by the same word. These follow the quotation. */}
                <div className="mb-1" style={{ display: "flex", gap: "10px" }}>
                  <span style={labelStyle}>
                    {discountAmount > 0
                      ? "Total amount before discount:"
                      : "Total amount:"}
                  </span>
                  <span style={valueStyle}><M>₹ {allProductsTotal || 0}</M></span>
                </div>

                {/* 588 of the 1,759 orders carry a discount, and it was
                    taken off the figure above without ever being shown, so
                    the lines did not add up to the total. */}
                {discountAmount > 0 ? (
                  <>
                    <div className="mb-1" style={{ display: "flex", gap: "10px" }}>
                      <span style={labelStyle}>
                        Discount ({Number(order?.discount || 0).toFixed(2)}%):
                      </span>
                      <span style={valueStyle}>- <M>₹ {discountAmount}</M></span>
                    </div>
                    <div className="mb-1" style={{ display: "flex", gap: "10px" }}>
                      <span style={labelStyle}>Total amount after discount:</span>
                      <span style={valueStyle}><M>₹ {totalBeforeCharges || 0}</M></span>
                    </div>
                  </>
                ) : null}
                <div
                  className="mb-1"
                  style={{ display: "flex", gap: "10px", alignItems: "center" }}
                >
                  <span style={labelStyle}>Manpower Charge:</span>

                  {!isEditingManpower ? (
                    <>
                      <span style={valueStyle}>
                        <M>₹ {order?.labourecharge ?? 0}</M>
                      </span>

                      {showWriteControls && (
                        <Button
                          variant="link"
                          size="sm"
                          style={{
                            padding: "0",
                            height: "20px",
                            display: "flex",
                            alignItems: "center",
                          }}
                          onClick={() => setIsEditingManpower(true)}
                          disabled={order?.orderStatus === "cancelled"}
                        >
                          <FaEdit style={{ fontSize: "14px" }} />
                        </Button>
                      )}
                    </>
                  ) : (
                    <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                      <Form.Control
                        type="number"
                        step="1"
                        value={manpowerValue}
                        onChange={(e) => setManpowerValue(Number(e.target.value))}
                        style={{ maxWidth: "100px", height: "30px" }}
                        disabled={order?.orderStatus === "cancelled"}
                      />

                      <BusyButton
                        variant="success"
                        size="sm"
                        onClick={handleSaveManpower}
                        disabled={isSavingManpower}
                      >
                        {isSavingManpower ? (
                          <Spinner animation="border" size="sm" />
                        ) : (
                          <FaCheck />
                        )}
                      </BusyButton>

                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => {
                          setManpowerValue(order?.labourecharge || 0);
                          setIsEditingManpower(false);
                        }}
                      >
                        <FaTimes />
                      </Button>
                    </div>
                  )}
                </div>
                <div className="mb-1" style={{ display: "flex", gap: "10px" }}>
                  <span style={labelStyle}>Transportation:</span>
                  <span style={valueStyle}><M>₹ {order.transportcharge}</M></span>
                </div>
                <div
                  className="mb-1"
                  style={{ display: "flex", gap: "10px", alignItems: "center" }}
                >
                  <span style={labelStyle}>Additional Transportation:</span>

                  {!isEditingTransport ? (
                    <>
                      <span style={valueStyle}>
                        <M>₹ {order.additionalTransportation ?? 0}</M>
                      </span>
                      {showWriteControls && (
                        <Button
                          variant="link"
                          size="sm"
                          style={{
                            padding: "0",
                            height: "20px",
                            display: "flex",
                            alignItems: "center",
                          }}
                          onClick={() => setIsEditingTransport(true)}
                          disabled={order && order.orderStatus === "cancelled"}
                        >
                          <FaEdit style={{ fontSize: "14px", margin: "0" }} />
                        </Button>
                      )}
                    </>
                  ) : (
                    <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                      <Form.Control
                        type="number"
                        step="1"
                        value={additionalTransportation}
                        onChange={handleTransportChange}
                        style={{ maxWidth: "100px", height: "30px" }}
                        disabled={order && order.orderStatus === "cancelled"} // ✅ also disable input
                      />
                      <BusyButton
                        variant="success"
                        size="sm"
                        onClick={handleSaveTransport}
                        disabled={
                          isSavingTransport || (order && order.orderStatus === "cancelled")
                        } // ✅ disable when cancelled
                      >
                        {isSavingTransport ? (
                          <Spinner animation="border" size="sm" />
                        ) : (
                          <FaCheck />
                        )}
                      </BusyButton>
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={handleCancelTransportEdit}
                        disabled={order && order.orderStatus === "cancelled"} // ✅ disable cancel too
                      >
                        <FaTimes />
                      </Button>
                    </div>
                  )}
                </div>
                {/* Reupholestry is added into the total below and 25 orders
                    carry one, so it was money appearing from nowhere. */}
                <div className="mb-1" style={{ display: "flex", gap: "10px" }}>
                  <span style={labelStyle}>Reupholestry:</span>
                  <span style={valueStyle}>
                    <M>₹ {order?.refurbishmentAmount ?? 0}</M>
                  </span>
                </div>

                <div className="mb-1" style={{ display: "flex", gap: "10px" }}>
                  <span style={labelStyle}>Sub-Total:</span>
                  <span style={valueStyle}><M>₹ {totalAfterCharges || 'N/A'}</M></span>
                </div>
                <div className="mb-1" style={{ display: "flex", gap: "10px" }}>
                  <span style={labelStyle}>
                    GST ({Number(order?.GST || 0).toFixed(2)}%):
                  </span>
                  <span style={valueStyle}><M>₹ {gstAmount || 'N/A'}</M></span>
                </div>
                <div className="mb-1" style={{ display: "flex", gap: "10px" }}>
                  <span style={labelStyle}>Grand Total:</span>
                  {/* <span style={valueStyle}><M>₹ {grandTotal}</M></span> */}
                  <span style={valueStyle}><M>₹ {order?.GrandTotal || "N/A"}</M></span>
                </div>
                {/* )} */}



                {/* <div
                  className="mb-1"
                  style={{ display: "flex", gap: "10px", alignItems: "center", lineHeight: "1.2" }}
                >
                  <span style={labelStyle}>Roundoff:</span>
                  {!isEditingRoundOff ? (
                    <>
                      <span style={valueStyle}><M>₹ {roundOff}</M></span>
                      <Button
                        variant="link"
                        size="sm"
                        style={{ padding: "0", height: "20px", display: "flex", alignItems: "center" }}
                        onClick={() => setIsEditingRoundOff(true)}
                      >
                        <FaEdit style={{ fontSize: "14px", margin: "0" }} />
                      </Button>
                    </>
                  ) : (
                    <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                      <Form.Control
                        type="number"
                        step="0.01"
                        value={roundOff}
                        onChange={handleRoundOffChange}
                        style={{ maxWidth: "100px", height: "30px" }}
                      />
                      <BusyButton
                        variant="success"
                        size="sm"
                        onClick={handleSaveRoundOff}
                      >
                        <FaCheck className="fa-1x" />
                      </BusyButton>
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={handleCancelRoundOff}
                      >
                        <FaTimes />
                      </Button>
                    </div>
                  )}
                </div> */}
                {/* <div className="mb-1" style={{ display: "flex", gap: "10px" }}>
                  <span style={labelStyle}>paid so far:</span>
                  <span style={valueStyle}><M>₹ {amountPaid}</M></span>
                </div>
                <div className="mb-1" style={{ display: "flex", gap: "10px" }}>
                  <span style={labelStyle}>remaining pay:</span>
                  <span style={valueStyle}><M>₹ {amountPending}</M></span>
                </div> */}
              </div>
            </div>
            <div className="od-sec">
              <span className="od-sec__title">
                <FaBoxOpen /> Products
              </span>
              {/* One line instead of a tooltip on every greyed control, so
                  it is clear the buttons are off by policy and not broken. */}
              {readOnly && !pdfMode ? (
                <span className="od-readonly-note">{READ_ONLY_HINT}</span>
              ) : null}
              {showWriteControls && (
                <div>
                  <Button
                    className="eq-primary"
                    onClick={handleShowAdd}
                    disabled={productsLocked}
                  >
                    <FaPlus />{" "}
                    {addProductLoading ? "Adding Product..." : "Add Product"}
                  </Button>
                  {/* <Button
                    variant="outline-success"
                    size="sm"
                    style={{ fontSize: 12, padding: "2px 14px" }}
                    onClick={() => setShowRefModal(true)}
                    disabled={order && order.orderStatus === "cancelled"}
                  >
                    Add Refurbishment
                  </Button> */}
                </div>
              )}
            </div>


            {/* products table */}
            {/* Dragging is not discoverable on its own, so it is named. The
                bulk delete sits on the same line and only appears once
                something is ticked, so the bar is quiet until it is useful. */}
            {showWriteControls && (
              <div className="qd-tablebar">
                <div className="qd-reorder-hint">
                  <FaGripVertical />
                  <span>
                    {savingOrder
                      ? "Saving the new order..."
                      : "Drag a row by its handle to change the product order"}
                  </span>
                </div>

                {selectedProductIds.length > 0 ? (
                  <div className="qd-bulkbar">
                    <span className="qd-bulkbar__count">
                      {selectedProductIds.length} selected
                    </span>
                    <Button
                      variant="link"
                      size="sm"
                      className="qd-bulkbar__clear"
                      onClick={() => setSelectedProducts([])}
                      disabled={productsLocked}
                    >
                      Clear
                    </Button>
                    <BusyButton
                      variant="danger"
                      size="sm"
                      onClick={handleDeleteSelectedProducts}
                      disabled={productsLocked}
                    >
                      <FaTrashAlt style={{ marginRight: 6 }} />
                      Delete {selectedProductIds.length}
                    </BusyButton>
                  </div>
                ) : null}
              </div>
            )}
            <div className="table-responsive mb-3 qd-products">
              <Table
                bordered
                size="sm"
                style={{ background: "#fff", fontSize: 13, borderRadius: 8 }}
              >
                <thead>
                  <tr style={{ background: "#f3f6fa" }}>
                    {/* The PDF has neither ticks nor reordering, so neither
                        column is drawn for it. */}
                    {showWriteControls && (
                      <th style={{ width: 40 }} className="qd-check-cell">
                        <Form.Check
                          type="checkbox"
                          aria-label="Select all products"
                          title="Select all products"
                          checked={
                            products.length > 0 &&
                            selectedProductIds.length === products.length
                          }
                          /* Part-ticked when some but not all are chosen, so
                             the box never claims the whole table. */
                          ref={(el) => {
                            if (el) {
                              const box = el.querySelector("input");
                              if (box)
                                box.indeterminate =
                                  selectedProductIds.length > 0 &&
                                  selectedProductIds.length < products.length;
                            }
                          }}
                          onChange={toggleAllProductsSelected}
                          disabled={productsLocked || products.length === 0}
                        />
                      </th>
                    )}
                    {showWriteControls && (
                      <th style={{ width: 36 }} aria-label="Reorder" />
                    )}
                    <th>Slot Date</th>
                    <th>Product Name</th>
                    <th>Colour</th>
                    <th>Product img</th>
                    {!pdfMode && <th>Remaining Stock</th>}
                    <th>Selected Qty</th>
                    <th>Days</th>
                    {!pdfMode && <th>Product Price</th>}
                    {/* you have t comment these 2 */}
                    {/* <th>Price/Qty</th> */}
                    {/* <th>Total</th> */}
                    {showWriteControls && <th>Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {products.map((prod, idx) => {
                    // const slotDate =
                    //   order.slots && order.slots.length > 0
                    //     ? `${order.slots[0].quoteDate} to ${order.slots[0].endDate}`
                    //     : "No Slot";

                    // see if grandottal calc works here too
                    // if (idx === 0) console.log("prod order:", prod);
                    // let days = 1;
                    // const quoteDate = prod.productQuoteDate || slot.quoteDate;
                    // const endDate = prod.productEndDate || slot.endDate;

                    // if (quoteDate && endDate) {
                    //   const start =
                    //     quoteDate instanceof Date
                    //       ? quoteDate
                    //       : parseDate(quoteDate);
                    //   const end =
                    //     endDate instanceof Date ? endDate : parseDate(endDate);
                    //   days =
                    //     Math.floor((end - start) / (1000 * 60 * 60 * 24)) + 1;
                    //   if (isNaN(days) || days < 1) days = 1;
                    // }

                    // const price = prod.ProductPrice || 0;
                    // prod.days = days;
                    // prod.productTotal = price * days * prod.quantity;
                    // console.log(`${prod.productName} productTotal: ${prod.productTotal}`)

                    // if (idx === 0) console.log("date difference fr prod.prodname: ", prod.productName, days);

                    return (
                      <tr
                        key={idx}
                        draggable={
                          showWriteControls && !savingOrder && editIdx === null
                        }
                        onDragStart={(e) => {
                          setDragFrom(idx);
                          e.dataTransfer.effectAllowed = "move";
                          /* Firefox will not start a drag without this. */
                          e.dataTransfer.setData("text/plain", String(idx));
                        }}
                        onDragOver={(e) => {
                          if (dragFrom === null) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = "move";
                          if (dragOverIdx !== idx) setDragOverIdx(idx);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          handleReorder(dragFrom, idx);
                          setDragFrom(null);
                          setDragOverIdx(null);
                        }}
                        onDragEnd={() => {
                          setDragFrom(null);
                          setDragOverIdx(null);
                        }}
                        className={
                          (dragFrom === idx ? "qd-row--dragging " : "") +
                          (dragOverIdx === idx &&
                          dragFrom !== null &&
                          dragFrom !== idx
                            ? "qd-row--over"
                            : "")
                        }
                      >
                        {showWriteControls && (
                          <td className="qd-check-cell">
                            <Form.Check
                              type="checkbox"
                              aria-label={
                                "Select " + (resolveProductName(prod) || "product")
                              }
                              checked={selectedProducts.includes(
                                String(prod.productId)
                              )}
                              onChange={() => toggleProductSelected(prod.productId)}
                              disabled={productsLocked}
                            />
                          </td>
                        )}
                        {showWriteControls && (
                          <td className="qd-handle-cell" title="Drag to reorder">
                            <span className="qd-handle" aria-hidden="true">
                              <FaGripVertical />
                            </span>
                          </td>
                        )}
                        <td style={{ verticalAlign: "middle", width: "25%" }}>
                          {editIdx === idx ? (
                            <>
                              <div className="d-flex">
                                <DatePicker
                                  selected={
                                    productDates[prod.productId]
                                      ?.productQuoteDate ||
                                    parseDate(prod.productQuoteDate)
                                  }
                                  onChange={(date) =>
                                    handleDateChange(
                                      prod.productId,
                                      "productQuoteDate",
                                      date,
                                      prod.productQuoteDate ||
                                      order?.slots[0]?.quoteTime
                                    )
                                  }
                                  dateFormat="dd/MM/yyyy"
                                  className="form-control"
                                  minDate={parseDate(order.slots[0].quoteDate)} // Ensure date is within range
                                  maxDate={parseDate(order.slots[0].endDate)} // Ensure date is within range
                                  disabled={
                                    productsLocked
                                  }
                                />
                                {console.log("end date: ", productDates[prod.productId])}
                                <DatePicker
                                  selected={
                                    productDates[prod.productId]
                                      ?.productEndDate ||
                                    parseDate(prod.productEndDate)
                                  }
                                  onChange={(date) =>
                                    handleDateChange(
                                      prod.productId,
                                      "productEndDate",
                                      date,
                                      prod.productEndDate ||
                                      order?.slots[0]?.endTime
                                    )
                                  }
                                  dateFormat="dd/MM/yyyy"
                                  className="form-control"
                                  minDate={parseDate(order.slots[0].quoteDate)}
                                  maxDate={parseDate(order.slots[0].endDate)}
                                  disabled={
                                    productsLocked
                                  }
                                />
                              </div>
                              <Form.Select
                                className="m-0 mt-1"
                                value={
                                  productDates[prod.productId]?.productSlot ||
                                  prod.productSlot
                                }
                                onChange={(e) =>
                                  handleDateChange(
                                    prod.productId,
                                    "productSlot",
                                    e.target.value,
                                    e.target.value
                                  )
                                }
                                disabled={
                                  productsLocked
                                }
                              >
                                {deliveryDismantleSlots.map((s) => (
                                  <option key={s} value={s}>
                                    {s}
                                  </option>
                                ))}
                              </Form.Select>
                            </>
                          ) : (
                            <>
                              {/* If not in edit mode, just show the date and slot */}
                              <span
                                style={{
                                  fontSize: "14px",
                                  fontWeight: "500",
                                  color: "#444",
                                  marginRight: "10px",
                                }}
                              >
                                {/* Show productQuoteDate */}
                                {/* {productDates[prod.productId]?.productQuoteDate
                                ? formatDateToDDMMYYYY(
                                    productDates[prod.productId]
                                      ?.productQuoteDate
                                  )
                                : order?.slots[0]?.quoteDate ||
                                  "No date available"}
                              {"    "} */}

                                {prod.productQuoteDate}
                                <span style={{ paddingLeft: "10px" }}>To</span>
                              </span>
                              <span
                                style={{
                                  fontSize: "14px",
                                  fontWeight: "500",
                                  color: "#444",
                                }}
                              >
                                {/* Show productEndDate */}
                                {/* {productDates[prod.productId]?.productEndDate
                                ? formatDateToDDMMYYYY(
                                    productDates[prod.productId]?.productEndDate
                                  )
                                : order?.slots[0]?.endDate ||
                                  "No date available"} */}

                                {prod.productEndDate}
                              </span>
                              {/* Show productSlot */}
                              <div>
                                {productDates[prod.productId]?.productSlot ||
                                  prod.productSlot}
                              </div>
                            </>
                          )}
                        </td>

                        <td>{resolveProductName(prod)}</td>
                        {/* Blank rather than a placeholder: most lines have
                            no colour, and a column of dashes reads as a
                            fault rather than as nothing to say. */}
                        <td style={{ verticalAlign: "middle" }}>
                          {editIdx === idx && !pdfMode ? (
                            <Form.Control
                              type="text"
                              maxLength={80}
                              value={editColour}
                              onChange={(e) => setEditColour(e.target.value)}
                              placeholder="Colour"
                              style={{
                                minWidth: 120,
                                padding: "2px 6px",
                                fontSize: 13,
                              }}
                            />
                          ) : (
                            prod.colour || ""
                          )}
                        </td>
                        <td>
                          <img
                            src={`${prod.ProductIcon}`}
                            alt={resolveProductName(prod)}
                            style={{ width: "50px", height: "50px" }}
                            crossOrigin="anonymous"
                          />
                        </td>
                        {!pdfMode && (
                          <td style={{ color: "#1a73e8", fontWeight: 500 }}>
                            {prod.availableStock}
                          </td>
                        )}
                        <td>
                          {editIdx === idx ? (
                            <Form.Control
                              type="number"
                              min={1}
                              max={prod.availableStock + prod.quantity}
                              value={editQty}
                              onChange={(e) => {
                                let val = e.target.value.replace(/^0+/, "");
                                setEditQty(
                                  val === ""
                                    ? ""
                                    : Math.max(
                                      1,
                                      Math.min(
                                        Number(val),
                                        prod.availableStock + prod.quantity
                                      )
                                    )
                                );
                              }}
                              style={{
                                width: 70,
                                padding: "2px 6px",
                                fontSize: 13,
                              }}
                              autoFocus
                            />
                          ) : (
                            prod.quantity
                          )}
                        </td>
                        <td>{prod.days}</td>
                        {!pdfMode && (
                          <td>
                            {editIdx === idx ? (
                              <Form.Control
                                type="number"
                                min={0}
                                value={editPrice}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setEditPrice(
                                    val === "" ? "" : Math.max(0, Number(val))
                                  );
                                }}
                                style={{
                                  width: 100,
                                  padding: "2px 6px",
                                  fontSize: 13,
                                }}
                                title="Only this order changes; the product keeps its own price"
                              />
                            ) : (
                              <><M>&#8377;{Number(prod.productPrice) || 0}</M></>
                            )}
                          </td>
                        )}
                        {/* you have t comment these 2 */}
                        {/* <td><M>₹{(prod.productPrice)}</M></td> */}
                        {/* <td><M>₹{prod.productTotal}</M></td> */}
                        {/* {(idx === 0) && console.log(`prod.total * days: ${prod.total * days} prod.productName: ${prod.productName}prod.total: ${prod.total}`)} */}
                        {showWriteControls && (
                          <td>
                            {editIdx === idx ? (
                              <>
                                <BusyButton
                                  variant="success"
                                  size="sm"
                                  style={{ padding: "2px 6px", marginRight: 4 }}
                                  onClick={() => handleEditSave(idx)}
                                >
                                  <FaCheck />
                                </BusyButton>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  style={{ padding: "2px 6px" }}
                                  onClick={() => setEditIdx(null)}
                                >
                                  <FaTimes />
                                </Button>
                              </>
                            ) : (
                              <>
                                <Button
                                  variant="link"
                                  size="sm"
                                  style={{ color: "#157347", padding: 0 }}
                                  onClick={() =>
                                    handleEdit(idx, prod.quantity, prod.productPrice, prod.colour)
                                  }
                                  disabled={
                                    productsLocked
                                  }
                                >
                                  <FaEdit />
                                </Button>
                                <BusyButton
                                  variant="link"
                                  size="sm"
                                  style={{
                                    color: "#d00",
                                    padding: 0,
                                    marginLeft: 8,
                                  }}
                                  onClick={() => handleDelete(idx)}
                                  disabled={
                                    productsLocked
                                  }
                                >
                                  <FaTrashAlt />
                                </BusyButton>
                              </>
                            )}
                          </td>)}
                      </tr>
                    );
                  })}
                  {console.log(`*** products: `, products)}
                  {/* {
                    (
                      <tr>
                        <td colSpan={6} className="text-end">
                          <strong>Products Total:</strong>
                        </td>
                        <td className="text-end">
                          <strong><M>₹{products.reduce((acc, curr) => acc + curr?.productTotal, 0)}</M></strong>
                        </td>
                      </tr>
                    )}
                  {
                    (
                      <tr>
                        <td colSpan={6} className="text-end">
                          <strong>Paid Total:</strong>
                        </td>
                        <td className="text-end">
                          <strong><M>₹{order?.payments.reduce((acc, curr) => acc + curr?.advancedAmount, 0)}</M></strong>
                        </td>
                      </tr>
                    )} */}
                </tbody>
              </Table>
            </div>






            {!pdfMode && (
              <div className="d-flex flex-wrap gap-2 mt-3">
                {/* <Button
                  variant="primary"
                  size="sm"
                  style={{ fontSize: 13, fontWeight: 600 }}
                  onClick={() => navigate(`/invoice/${id}`, { state: { orderData: order, grandTotal } })}
                  disabled={order && order.orderStatus === "cancelled"}
                >
                  Generate Invoice
                </Button> */}
                {/* <Button
                  variant="info"
                  size="sm"
                  style={{ color: "#fff", fontSize: 13, fontWeight: 600 }}
                  onClick={() => navigate(`/refurbishment-invoice/${id}`)}
                  disabled={order && order.orderStatus === "cancelled"}
                >
                  Refurbishment Invoice
                </Button> */}
                {/* <Button
                  variant="primary"
                  size="sm"
                  style={{ fontSize: 13, fontWeight: 600 }}
                  onClick={handleShowGenerateModal}
                  disabled={order && order.orderStatus === "cancelled"}
                >
                  Pay Amount
                </Button> */}
                {!readOnly && (
                  <BusyButton
                    variant="danger"
                    size="sm"
                    className="ml-auto od-cancel"
                    onClick={handleCancelOrder}
                    disabled={order && order.orderStatus === "cancelled"}
                  >
                    <FaBan /> Cancel Order
                  </BusyButton>
                )}
              </div>
            )}


          </Card.Body>
        </Card>


        <Card className="shadow-sm mb-4 qd-card qd-inv">
          <Card.Body>
            <div className="od-sec">
              <span className="od-sec__title">
                <FaBoxOpen /> Inventory
              </span>
              <BusyButton
                className="eq-ghost"
                onClick={fetchFilteredInventoryForOrder}
                disabled={inventoryLoading}
              >
                <FaSyncAlt />{" "}
                {inventoryLoading ? "Fetching..." : "Refresh"}
              </BusyButton>
            </div>

            {inventoryError ? (
              <div className="text-danger" style={{ fontSize: 13 }}>
                {inventoryError}
              </div>
            ) : null}

            <div className="table-responsive">
              <Table bordered hover size="sm" style={{ background: "#fff", fontSize: 13 }}>
                <thead className="table-light">
                  <tr>
                    <th style={{ width: 70 }}>#</th>
                    <th>Product</th>
                    <th style={{ width: 90 }}>Icon</th>
                    <th style={{ width: 160 }}>Available Stock</th>
                    <th style={{ width: 160 }}>Blocked</th>
                    <th style={{ width: 160 }}>Under Quotations</th>
                  </tr>
                </thead>
                <tbody>
                  {inventoryLoading ? (
                    <tr>
                      <td colSpan={6} className="text-center">
                        <Spinner animation="border" size="sm" />
                      </td>
                    </tr>
                  ) : inventoryRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="text-center text-muted">
                        No inventory found.
                      </td>
                    </tr>
                  ) : (
                    inventoryRows.map((item, idx) => {
                      const prod = allProducts.find((p) => String(p._id) === String(item.productId));
                      const icon = prod?.ProductIcon;
                      return (
                        <tr key={item.productId}>
                          <td>{idx + 1}</td>
                          <td style={{ fontWeight: 600 }}>{item.productName}</td>
                          <td>
                            {icon ? (
                              <img
                                src={`${icon}`}
                                alt={item.productName}
                                style={{
                                  width: 44,
                                  height: 44,
                                  borderRadius: 10,
                                  objectFit: "cover",
                                  border: "1px solid #eee",
                                  background: "#fafafa",
                                }}
                                onError={(e) => {
                                  e.currentTarget.style.display = "none";
                                }}
                              />
                            ) : (
                              <div
                                style={{
                                  width: 44,
                                  height: 44,
                                  borderRadius: 10,
                                  background: "#f1f3f5",
                                  border: "1px solid #eee",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  fontWeight: 800,
                                  color: "#666",
                                }}
                                title="No Icon"
                              >
                                {String(item.productName || "P").slice(0, 1).toUpperCase()}
                              </div>
                            )}
                          </td>
                          <td>{item.availableStock}</td>
                          <td>
                            {Number(item.reservedStock) > 0 ? (
                              <button
                                type="button"
                                className="uq-link"
                                title="See which orders are holding this product"
                                onClick={() => setBlockedOrdersRow(item)}
                              >
                                {item.reservedStock}
                              </button>
                            ) : (
                              <span className="uq-plain">0</span>
                            )}
                          </td>
                          <td
                            style={
                              item.availableStock < item.pendingQuotationQty
                                ? { color: "#D97706", fontWeight: 700 }
                                : {}
                            }
                          >
                            {Number(item.pendingQuotationQty) > 0 ? (
                              <button
                                type="button"
                                className={
                                  "uq-link" +
                                  (item.availableStock < item.pendingQuotationQty
                                    ? " is-over"
                                    : "")
                                }
                                title="See which quotations hold this product"
                                onClick={() => setUnderQuotationsRow(item)}
                              >
                                {item.pendingQuotationQty}
                              </button>
                            ) : (
                              <span className="uq-plain">0</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </Table>
            </div>
          </Card.Body>
        </Card>

        {/* Add Product Modal */}
        <Modal show={showAdd} onHide={handleCloseAdd} centered size="lg">
          <Modal.Header closeButton>
            <Modal.Title>Add Product</Modal.Title>
          </Modal.Header>
          <Modal.Body>
            <Form>
              <Form.Group className="mb-3" controlId="addProductSelect">
                <Form.Label>Product Name</Form.Label>
                <Select
                  options={availableToAdd.map((p) => ({
                    value: p._id,
                    label: p.ProductName,
                  }))}
                  value={
                    pick
                      ? {
                          value: pick.productId,
                          label: pick.product?.ProductName || pick.productId,
                        }
                      : null
                  }
                  onChange={handleProductPick}
                  isClearable
                  placeholder="Search products..."
                  menuPortalTarget={
                    typeof document !== "undefined" ? document.body : null
                  }
                  styles={{
                    menuPortal: (base) => ({ ...base, zIndex: 2000 }),
                  }}
                />
                <Form.Text muted>
                  One product at a time. Set how many, then add it.
                </Form.Text>
              </Form.Group>

              {/* The chosen product, its free stock and its quantity - all in
                  view at once, which is what the multi-select menu used to
                  cover up. */}
              {pick ? (
                <div className="qa-pick">
                  <div className="qa-pick__name">
                    {pick.product?.ProductName || "Product"}
                  </div>

                  <div className="qa-pick__grid">
                    <div className="qa-pick__cell">
                      <span className="qa-pick__cap">Available</span>
                      <strong>
                        {pick.loading ? (
                          <Spinner animation="border" size="sm" />
                        ) : (
                          pick.availableStock
                        )}
                      </strong>
                    </div>

                    <div className="qa-pick__cell">
                      <span className="qa-pick__cap">Quantity</span>
                      <Form.Control
                        type="number"
                        min={1}
                        max={pick.availableStock || 1}
                        value={pick.qty}
                        disabled={pick.loading || pick.availableStock <= 0}
                        onChange={(e) => setPickQty(e.target.value)}
                        size="sm"
                        className="qa-pick__qty"
                        autoFocus
                      />
                    </div>

                    <div className="qa-pick__cell">
                      <span className="qa-pick__cap">Price each</span>
                      <strong><M>&#8377;{priceOf(pick)}</M></strong>
                    </div>

                    <div className="qa-pick__cell">
                      <span className="qa-pick__cap">Line total</span>
                      <strong><M>&#8377;{lineTotalOf(pick)}</M></strong>
                    </div>
                  </div>

                  {/* Colour names run long - "Rani Pink, Baby Pink & White"
                      - so this gets a full line rather than a fifth column
                      squeezed into the figures above. */}
                  <div className="qa-pick__colour">
                    <label className="qa-pick__cap" htmlFor="qa-pick-colour">
                      Colour
                    </label>
                    <Form.Control
                      id="qa-pick-colour"
                      type="text"
                      size="sm"
                      maxLength={80}
                      value={pick.colour || ""}
                      onChange={(e) => setPickColour(e.target.value)}
                      placeholder="Which colour for this order? Leave blank if it does not matter"
                      disabled={pick.loading}
                    />
                  </div>

                  {!pick.loading && pick.availableStock <= 0 ? (
                    <div className="qa-pick__warn">
                      Nothing free on these dates, so this one cannot be added.
                    </div>
                  ) : null}

                  <div className="qa-pick__act">
                    <Button
                      variant="outline-primary"
                      size="sm"
                      disabled={!rowIsReady(pick)}
                      onClick={commitPick}
                    >
                      Add to list
                    </Button>
                    <span className="qa-pick__note">
                      Or press <strong>Add</strong> below to save just this one.
                    </span>
                  </div>
                </div>
              ) : null}

              {addRows.length ? (
                <div className="qa-picked">
                  <div className="qa-picked__head">
                    <span>Product</span>
                    <span className="text-center">Available</span>
                    <span className="text-center">Qty</span>
                    <span className="text-end">Price</span>
                    <span className="text-end">Total</span>
                    <span />
                  </div>

                  {addRows.map((row) => {
                    const price = priceOf(row);
                    const over =
                      !row.loading &&
                      row.availableStock > 0 &&
                      Number(row.qty) > row.availableStock;
                    const none = !row.loading && row.availableStock <= 0;

                    return (
                      <div
                        key={row.productId}
                        className={`qa-picked__row${none ? " is-blocked" : ""}`}
                      >
                        <span className="qa-picked__name">
                          {row.product?.ProductName || "Product"}
                          {none ? (
                            <span className="qa-picked__warn">
                              Nothing free on these dates
                            </span>
                          ) : over ? (
                            <span className="qa-picked__warn">
                              Cannot exceed {row.availableStock}
                            </span>
                          ) : null}
                          <Form.Control
                            type="text"
                            size="sm"
                            maxLength={80}
                            className="qa-picked__colour"
                            value={row.colour || ""}
                            onChange={(e) =>
                              setRowColour(row.productId, e.target.value)
                            }
                            placeholder="Colour (optional)"
                            aria-label={`Colour for ${
                              row.product?.ProductName || "product"
                            }`}
                          />
                        </span>

                        <span className="text-center">
                          {row.loading ? (
                            <Spinner animation="border" size="sm" />
                          ) : (
                            row.availableStock
                          )}
                        </span>

                        <span className="text-center">
                          <Form.Control
                            type="number"
                            min={1}
                            max={row.availableStock || 1}
                            value={row.qty}
                            disabled={row.loading || none}
                            onChange={(e) =>
                              setRowQty(row.productId, e.target.value)
                            }
                            size="sm"
                            className="qa-picked__qty"
                          />
                        </span>

                        <span className="text-end"><M>&#8377;{price}</M></span>
                        <span className="text-end qa-picked__total">
                          <M>&#8377;{lineTotalOf(row)}</M>
                        </span>

                        <span className="text-end">
                          <button
                            type="button"
                            className="qa-picked__x"
                            onClick={() => removeAddRow(row.productId)}
                            aria-label={`Remove ${
                              row.product?.ProductName || "product"
                            }`}
                          >
                            &times;
                          </button>
                        </span>
                      </div>
                    );
                  })}

                  <div className="qa-picked__foot">
                    <span>
                      {addRows.length}{" "}
                      {addRows.length === 1 ? "product" : "products"} on the list
                    </span>
                    <span className="qa-picked__sum">
                      <M>&#8377;{addRowsTotal}</M>
                    </span>
                  </div>
                </div>
              ) : null}
            </Form>
          </Modal.Body>
          <Modal.Footer>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleCloseAdd}
              disabled={addProductLoading}
            >
              Cancel
            </Button>
            <BusyButton
              variant="primary"
              size="sm"
              disabled={addProductLoading || !saveReady}
              onClick={() => handleAddProduct(rowsToSave)}
            >
              {addProductLoading
                ? "Adding..."
                : rowsToSave.length > 1
                  ? "Add " + rowsToSave.length + " products"
                  : "Add"}
            </BusyButton>          </Modal.Footer>
        </Modal>

      </div>
      <PendingQuotationsModal
        show={!!underQuotationsRow}
        onHide={() => setUnderQuotationsRow(null)}
        row={underQuotationsRow}
        startDate={inventoryRange.startDate}
        endDate={inventoryRange.endDate}
      />
      <BlockedOrdersModal
        show={!!blockedOrdersRow}
        onHide={() => setBlockedOrdersRow(null)}
        row={blockedOrdersRow}
        startDate={inventoryRange.startDate}
        endDate={inventoryRange.endDate}
      />
    </Container>
  );
};

export default OrderDetails;





