export function getBookingButtonState(status) {
    switch (status) {
        case "available":
            return { label: "Book now", disabled: false };
        case "sold-out":
            return { label: "Sold out", disabled: true };
        case "loading":
            return { label: "Loading...", disabled: true };
        default:
            return { label: "Unavailable", disabled: true };
    }
}
