import { useEffect, useRef, useState } from "react";
import { Form, Spinner } from "react-bootstrap";
import { FaPencilAlt, FaCheck, FaTimes } from "react-icons/fa";

/**
 * The address, with a pencil to correct it in place.
 *
 * Enquiries, quotations and orders all carry one typed-once address, and it
 * is wrong often enough - a venue moves, or it went in during a phone call -
 * that reopening the whole update form to fix one line was the slow way
 * round. The three screens share this so the behaviour cannot drift: the same
 * keys, the same validation, the same look.
 *
 * It owns nothing but the draft. Saving is the caller's job, because each
 * entity has its own endpoint and its own id, and the caller is what knows
 * whether the save succeeded.
 *
 * @param {string}   value      the address as stored
 * @param {Function} onSave     async (address) => void; throw to keep editing
 * @param {boolean}  disabled   hides the pencil (cancelled records, PDF mode)
 * @param {string}   placeholder shown when there is no address yet
 */
export default function AddressEdit({
  value,
  onSave,
  disabled = false,
  placeholder = "No address",
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const inputRef = useRef(null);

  /* A save elsewhere, or a reload, should show through rather than be hidden
     behind a stale draft - but not while the box is open and being typed in. */
  useEffect(() => {
    if (!editing) setDraft(String(value || ""));
  }, [value, editing]);

  useEffect(() => {
    if (editing && inputRef.current) inputRef.current.focus();
  }, [editing]);

  const start = () => {
    setDraft(String(value || ""));
    setEditing(true);
  };

  const cancel = () => {
    setDraft(String(value || ""));
    setEditing(false);
  };

  const commit = async () => {
    const next = draft.trim();

    /* Unchanged is not a save. Blank is refused here as well as on the
       server, so the trip is not made at all. */
    if (!next || next === String(value || "").trim()) {
      cancel();
      return;
    }

    setSaving(true);
    try {
      await onSave(next);
      setEditing(false);
    } catch {
      /* The caller has already said what went wrong; the box stays open so
         the typing is not lost. */
    } finally {
      setSaving(false);
    }
  };

  const onKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancel();
    }
  };

  if (!editing) {
    return (
      <span className="addr-edit">
        <span className={`addr-edit__text${value ? "" : " addr-edit__text--empty"}`}>
          {value || placeholder}
        </span>

        {!disabled && (
          <button
            type="button"
            className="addr-edit__btn"
            onClick={start}
            title="Edit address"
            aria-label="Edit address"
          >
            <FaPencilAlt />
          </button>
        )}
      </span>
    );
  }

  return (
    <span className="addr-edit addr-edit--editing">
      <Form.Control
        ref={inputRef}
        size="sm"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Enter address"
        disabled={saving}
        maxLength={500}
        className="addr-edit__input"
      />

      <button
        type="button"
        className="addr-edit__btn addr-edit__btn--ok"
        onClick={commit}
        disabled={saving}
        title="Save (Enter)"
        aria-label="Save address"
      >
        {saving ? <Spinner size="sm" animation="border" /> : <FaCheck />}
      </button>

      <button
        type="button"
        className="addr-edit__btn addr-edit__btn--no"
        onClick={cancel}
        disabled={saving}
        title="Cancel (Esc)"
        aria-label="Cancel"
      >
        <FaTimes />
      </button>
    </span>
  );
}
