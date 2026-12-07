"use strict";

const header = document.querySelector(".site-header");
const menu = document.querySelector(".menu-toggle");
const nav = document.getElementById("primary-nav");
const desktop = window.matchMedia("(min-width: 1024px)");

function setMenu(open) {
  menu.setAttribute("aria-expanded", String(open));
  nav.hidden = !desktop.matches && !open;
}

function syncMenu() {
  const focusInNav = nav.contains(document.activeElement);
  const focusOnMenu = document.activeElement === menu;
  menu.hidden = desktop.matches;
  setMenu(false);

  if (!desktop.matches && focusInNav) {
    menu.focus();
  } else if (desktop.matches && focusOnMenu) {
    nav.querySelector('[aria-current="page"]').focus();
  }
}

header.setAttribute("data-menu", "");
syncMenu();
desktop.addEventListener("change", syncMenu);

menu.addEventListener("click", () => {
  setMenu(menu.getAttribute("aria-expanded") !== "true");
});

header.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menu.getAttribute("aria-expanded") === "true") {
    event.preventDefault();
    setMenu(false);
    menu.focus();
  }
});

nav.addEventListener("click", (event) => {
  if (event.target.closest("a") && menu.getAttribute("aria-expanded") === "true") {
    setMenu(false);
    menu.focus();
  }
});

window.addEventListener("pageshow", (event) => {
  if (event.persisted) syncMenu();
});

function focusFragment() {
  const fragment = window.location.hash.slice(1);
  const target = document.getElementById(fragment);
  if (target?.getAttribute("tabindex") === "-1") {
    target.focus({ preventScroll: true });
  }
}

window.addEventListener("hashchange", focusFragment);
focusFragment();

const form = document.getElementById("enquiry-form");

if (form) {
  const fields = [...form.querySelectorAll("[required]")];
  const status = form.querySelector(".form-status");
  const emptyMessages = {
    name: "Enter your name.",
    email: "Enter your email address.",
    location: "Enter the location of your project.",
    project: "Tell us a little about your project."
  };

  function validateField(field) {
    const error = document.getElementById(`${field.id}-error`);
    let message = "";

    if (!field.value.trim()) {
      message = emptyMessages[field.id];
    } else if (field.validity.typeMismatch) {
      message = "Enter an email address in the format name@example.com.";
    }

    if (message) {
      field.setAttribute("aria-invalid", "true");
    } else {
      field.removeAttribute("aria-invalid");
    }

    error.textContent = message;
    error.hidden = !message;
    return !message;
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const invalidFields = fields.filter((field) => !validateField(field));

    if (invalidFields.length) {
      status.textContent = "Check the highlighted fields and try again.";
      invalidFields[0].focus();
      return;
    }

    form.reset();
    status.textContent = "Demonstration complete. No information was transmitted or stored.";
  });

  form.addEventListener("input", (event) => {
    status.textContent = "";
    if (event.target.getAttribute("aria-invalid") === "true") {
      validateField(event.target);
    }
  });

  form.noValidate = true;
  form.querySelector("fieldset").disabled = false;
}
