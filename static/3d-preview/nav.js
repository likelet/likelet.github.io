(() => {
  const button = document.querySelector(".menu-toggle");
  const nav = document.getElementById("primary-nav");
  const compact = window.matchMedia("(max-width: 800px)");

  function setOpen(open) {
    nav.hidden = compact.matches && !open;
    button.setAttribute("aria-expanded", String(open));
    button.textContent = open ? "Close" : "Menu";
  }

  function syncLayout() {
    button.hidden = !compact.matches;
    setOpen(false);
  }

  button.addEventListener("click", () => setOpen(nav.hidden));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && compact.matches && !nav.hidden) {
      setOpen(false);
      button.focus();
    }
  });
  compact.addEventListener("change", syncLayout);
  syncLayout();
})();
