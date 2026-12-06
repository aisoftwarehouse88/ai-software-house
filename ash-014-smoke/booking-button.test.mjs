import test from "node:test";
import assert from "node:assert/strict";
import { getBookingButtonState } from "./booking-button.mjs";

test("Available booking", () => {
    assert.deepEqual(getBookingButtonState("available"), {
        label: "Book now", disabled: false
    });
});

test("Sold out booking", () => {
    assert.deepEqual(getBookingButtonState("sold-out"), {
        label: "Sold out", disabled: true
    });
});

test("Loading booking", () => {
    assert.deepEqual(getBookingButtonState("loading"), {
        label: "Loading...", disabled: true
    });
});

test("Unknown status fails safely", () => {
    assert.deepEqual(getBookingButtonState("unknown"), {
        label: "Unavailable", disabled: true
    });
});
