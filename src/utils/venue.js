/**
 * The venue a booking happens at, as one line.
 *
 * Enquiries, quotations and orders all keep it, and the calendars all show
 * it the same way: under the client's name, where the slot time used to be.
 * One definition so the three cannot drift.
 *
 * `address` is the field in use - 2,377 of 2,381 enquiries and all 1,895
 * quotations carry one. `placeaddress` is the older name, set on a single
 * enquiry and on no quotation at all, and is read only so that record is
 * not blank.
 *
 * 146 of the stored addresses run over several lines - a venue name, then a
 * maps link on the next. The calendar row is a single line that ends in an
 * ellipsis, so the breaks collapse to spaces rather than running the last
 * word of one line into the first of the next.
 */
export const venueOf = (r) =>
  String(r?.address || r?.placeaddress || "")
    .replace(/\s+/g, " ")
    .trim();

export default venueOf;
