/**
 * What the signed-in account may change.
 *
 * The permission list in permissions.js answers "which pages", which is a
 * different question from "may this account write". A warehouse login holds
 * the Orders page so the people loading lorries can read an order; it was
 * never meant to add a product to one, edit a line, cancel it or delete it.
 *
 * The API enforces this - see middleware/warehouseWrite.js, which refuses
 * every write from a warehouse token except recording damaged or lost
 * stock. What is here only keeps the buttons in step with that, so nobody
 * clicks something that can only come back a 403.
 *
 * The role is read from the token rather than from a flag the panel sets,
 * for the same reason currentRole() is: it is the one copy the server also
 * reads, and it cannot drift.
 */
import { currentRole } from "./money";

/** The shared warehouse login. */
export const isWarehouse = () => currentRole() === "warehouse";

/**
 * May this account add, edit, delete or cancel a record?
 *
 * Everything except the warehouse, which is read-only apart from the
 * Damaged/Lost screen - that screen is the warehouse's own job and is left
 * alone on purpose.
 */
export const canEditRecords = () => !isWarehouse();

/** What to put on a control that is off for this reason. */
export const READ_ONLY_HINT =
  "Your account can view orders but not change them";
