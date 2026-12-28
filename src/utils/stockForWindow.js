/**
 * How many units a booking starting on `start` can draw on.
 *
 * The browser twin of the backend's utils/availability.stockForWindow, and
 * it has to agree with it: ProductStock is already the total less whatever
 * is away for repair and whatever is written off, and units under repair
 * count again once the booking begins on or after the day they are due
 * back. 20 owned with 5 away until the 30th is 15 for a job on the 29th
 * and 20 for one on the 31st.
 *
 * A window that begins before the ready-by date does not get them, because
 * they are not there on its first day.
 *
 * The two dates reach this from different places and have to be compared
 * carefully. `start` is what the date picker produced - local midnight on
 * the day the user clicked. `repairReadyDate` arrives from the API as an
 * ISO string built from a bare "YYYY-MM-DD", so it is UTC midnight. Taking
 * the picked day locally and the ready-by day in UTC reads both as the day
 * a person would name, whatever zone the browser is in.
 */
export const stockForWindow = (product, start) => {
  const onShelf = Number(product?.ProductStock) || 0;
  const underRepair = Number(product?.repairCount) || 0;
  if (underRepair <= 0) return onShelf;

  const readyBy = product?.repairReadyDate
    ? new Date(product.repairReadyDate)
    : null;
  if (!readyBy || isNaN(readyBy)) return onShelf;

  const from = start instanceof Date ? start : start ? new Date(start) : null;
  if (!from || isNaN(from)) return onShelf;

  const picked = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const ready = Date.UTC(
    readyBy.getUTCFullYear(),
    readyBy.getUTCMonth(),
    readyBy.getUTCDate()
  );

  return picked >= ready ? onShelf + underRepair : onShelf;
};

export default stockForWindow;
