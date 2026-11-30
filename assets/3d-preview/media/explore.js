(() => {
  const rendererURL = document.currentScript.dataset.renderer;
  const rotationStep = Math.PI / 12;
  const zoomStep = 1.2;

  function attach(figure) {
    const stage = figure.querySelector(".model-stage");
    const canvas = stage.querySelector("canvas");
    const pending = stage.querySelector(".model-pending");
    const fallback = stage.querySelector(".model-fallback");
    const tools = figure.querySelector(".model-tools");
    const description = tools.querySelector(".model-description");
    const features = [...tools.querySelectorAll("[data-feature]")];
    const descriptions = [...fallback.querySelectorAll("dd")];
    let renderer;
    let resizing;
    let selected = 0;
    let gesture;

    function setView(state) {
      figure.dataset.modelState = state;
      canvas.hidden = state !== "live";
      tools.hidden = state !== "live";
      pending.hidden = state !== "loading";
      fallback.hidden = state !== "fallback";
    }

    function select(id) {
      selected = id;
      features.forEach(button => {
        button.setAttribute("aria-pressed", String(Number(button.dataset.feature) === id));
      });
      description.textContent = descriptions[id - 1]?.textContent ?? "";
      renderer?.focus(id);
    }

    function reset() {
      select(0);
      renderer?.reset();
    }

    function useFallback() {
      resizing?.disconnect();
      renderer = null;
      gesture = null;
      select(0);
      setView("fallback");
    }

    async function start() {
      setView("loading");
      try {
        const { createRenderer } = await import(rendererURL);
        // The renderer measures the canvas when setting up its first camera view.
        setView("live");
        renderer = createRenderer(canvas, figure.dataset.scienceModel);
        resizing = new ResizeObserver(() => renderer?.render());
        resizing.observe(stage);
      } catch {
        useFallback();
      }
    }

    const actions = {
      left: () => renderer?.rotate(-rotationStep, 0),
      right: () => renderer?.rotate(rotationStep, 0),
      up: () => renderer?.rotate(0, rotationStep),
      down: () => renderer?.rotate(0, -rotationStep),
      in: () => renderer?.zoom(zoomStep),
      out: () => renderer?.zoom(1 / zoomStep),
      reset
    };

    tools.addEventListener("click", event => {
      const button = event.target.closest("button");
      if (!button || !renderer) return;
      if (button.dataset.view) {
        actions[button.dataset.view]();
      } else if (button.dataset.feature) {
        const id = Number(button.dataset.feature);
        select(id === selected ? 0 : id);
      }
    });

    canvas.addEventListener("keydown", event => {
      const keyMap = {
        ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down",
        "+": "in", "=": "in", "-": "out", Home: "reset"
      };
      const action = keyMap[event.key];
      if (!action || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      actions[action]();
    });

    canvas.addEventListener("pointerdown", event => {
      if (!renderer || !event.isPrimary || event.button !== 0) return;
      gesture = {
        id: event.pointerId, startX: event.clientX, startY: event.clientY,
        lastX: event.clientX, lastY: event.clientY, dragging: false
      };
    });

    canvas.addEventListener("pointermove", event => {
      if (!gesture || gesture.id !== event.pointerId) return;
      if (!gesture.dragging) {
        const dx = event.clientX - gesture.startX;
        const dy = event.clientY - gesture.startY;
        if (Math.hypot(dx, dy) < 5) return;
        if (event.pointerType === "touch" && Math.abs(dy) > Math.abs(dx)) {
          gesture = null;
          return;
        }
        gesture.dragging = true;
        canvas.setPointerCapture(event.pointerId);
      }
      const factor = 3.6 / canvas.clientWidth;
      renderer?.rotate((gesture.lastX - event.clientX) * factor, (event.clientY - gesture.lastY) * factor);
      gesture.lastX = event.clientX;
      gesture.lastY = event.clientY;
    });

    canvas.addEventListener("pointerup", event => {
      if (!gesture || gesture.id !== event.pointerId) return;
      if (!gesture.dragging && renderer) {
        const id = renderer.pick(event.clientX, event.clientY);
        select(id === selected ? 0 : id);
      }
      gesture = null;
    });

    canvas.addEventListener("pointerleave", () => {
      if (!gesture?.dragging) gesture = null;
    });
    canvas.addEventListener("pointercancel", () => { gesture = null; });
    canvas.addEventListener("lostpointercapture", () => { gesture = null; });

    canvas.addEventListener("webglcontextlost", event => {
      event.preventDefault();
      useFallback();
    });
    canvas.addEventListener("webglcontextrestored", start);

    setView("loading");
    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          observer.disconnect();
          start();
        }
      }, {rootMargin: "160px 0px"});
      observer.observe(stage);
    } else {
      start();
    }
  }

  document.querySelectorAll("[data-science-model]").forEach(attach);
})();
