(() => {
  const rendererURL = document.currentScript.dataset.renderer;
  const rotationStep = Math.PI / 12;
  const zoomStep = 1.2;

  function updateLandmark(figure, renderer) {
    const marker = figure.querySelector(".model-landmark");
    const point = renderer?.getLandmark();
    marker.hidden = !point;
    if (!point) return;
    marker.style.left = (point.x * 100) + "%";
    marker.style.top = (point.y * 100) + "%";
    marker.dataset.side = point.x > 0.5 ? "left" : "right";
    if (marker.firstElementChild.textContent !== point.label) {
      marker.firstElementChild.textContent = point.label;
    }
  }

  function attach(figure) {
    const stage = figure.querySelector(".model-stage");
    const canvas = stage.querySelector("canvas");
    const pending = stage.querySelector(".model-pending");
    const fallback = stage.querySelector(".model-fallback");
    const tools = figure.querySelector(".model-tools");
    const description = tools.querySelector(".model-description");
    const features = [...tools.querySelectorAll("[data-feature]")];
    const descriptions = [...fallback.querySelectorAll("dd")];
    const chapters = [...fallback.querySelectorAll(".model-steps-text li")].map(item => ({
      title: item.querySelector("strong").textContent,
      copy: item.querySelector("p").textContent
    }));
    const scrubber = tools.querySelector(".model-scrubber");
    const stops = [...tools.querySelectorAll("[data-step]")];
    const previous = tools.querySelector("[data-tour=previous]");
    const next = tools.querySelector("[data-tour=next]");
    const play = tools.querySelector("[data-tour=play]");
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const last = chapters.length - 1;
    let progress = 0;
    let chapterIndex = -1;
    let playing = false;
    let frame = 0;
    let hold = 0;
    let destination = null;
    let renderer;
    let resizing;
    let selected = 0;
    let gesture;

    function notifyView() {
      updateLandmark(figure, renderer);
    }

    function setPlayback(on) {
      playing = on;
      play.setAttribute("aria-label", on ? "Pause tour" : "Play tour");
      play.firstElementChild.textContent = on ? "Ⅱ" : "▶";
      play.lastElementChild.textContent = on ? "Pause" : "Play";
    }

    function cancelTransition() {
      cancelAnimationFrame(frame);
      clearTimeout(hold);
      destination = null;
    }

    function pause() {
      cancelTransition();
      if (playing) setPlayback(false);
    }

    function drawProgress(value) {
      progress = Math.max(0, Math.min(last, value));
      const index = Math.round(progress);
      const position = String(Number(progress.toFixed(3)));
      scrubber.value = position;
      scrubber.style.setProperty("--track-fill", (100 * progress / last) + "%");
      figure.dataset.storyProgress = position;
      previous.disabled = progress <= 0;
      next.disabled = progress >= last;
      if (index !== chapterIndex) {
        chapterIndex = index;
        const chapter = chapters[index];
        figure.dataset.storyStep = String(index);
        tools.querySelector(".model-chapter-count").textContent = (index + 1) + " / " + chapters.length;
        tools.querySelector(".model-chapter-title").textContent = chapter.title;
        tools.querySelector(".model-chapter-copy").textContent = chapter.copy;
        scrubber.setAttribute("aria-valuetext", "Stage " + (index + 1) + " of " + chapters.length + ": " + chapter.title);
        stops.forEach((stop, number) => {
          if (number === index) stop.setAttribute("aria-current", "step");
          else stop.removeAttribute("aria-current");
        });
      }
      renderer?.setProgress(progress);
      notifyView();
    }

    function waitAtStage() {
      if (!playing) return;
      if (progress >= last) {
        setPlayback(false);
        return;
      }
      hold = setTimeout(() => moveTo(Math.floor(progress) + 1), 2300);
    }

    function moveTo(value) {
      cancelTransition();
      const end = Math.max(0, Math.min(last, value));
      const start = progress;
      if (selected) select(0);
      if (reduceMotion.matches || Math.abs(end - start) < .001) {
        drawProgress(end);
        waitAtStage();
        return;
      }
      destination = end;
      const started = performance.now();
      const duration = Math.min(1350, 850 * Math.sqrt(Math.abs(end - start)));
      function animate(now) {
        const t = Math.max(0, Math.min(1, (now - started) / duration));
        drawProgress(t === 1 ? end : start + (end - start) * t * t * (3 - 2 * t));
        if (t < 1) {
          frame = requestAnimationFrame(animate);
        } else {
          destination = null;
          waitAtStage();
        }
      }
      frame = requestAnimationFrame(animate);
    }

    function jump(value) {
      pause();
      moveTo(value);
    }

    function togglePlayback() {
      if (playing) {
        pause();
        return;
      }
      pause();
      if (selected) select(0);
      if (progress >= last) drawProgress(0);
      figure.dispatchEvent(new Event("modeltourplay", {bubbles: true}));
      setPlayback(true);
      waitAtStage();
    }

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
      notifyView();
    }

    function reset() {
      select(0);
      renderer?.reset();
      notifyView();
    }

    function useFallback() {
      pause();
      resizing?.disconnect();
      renderer = null;
      gesture = null;
      select(0);
      setView("fallback");
      notifyView();
    }

    async function start() {
      setView("loading");
      try {
        const { createRenderer } = await import(rendererURL);
        // The renderer measures the canvas when setting up its first camera view.
        setView("live");
        renderer = createRenderer(canvas, figure.dataset.scienceModel);
        drawProgress(progress);
        resizing = new ResizeObserver(() => {
          renderer?.render();
          notifyView();
        });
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
      if (button === play) {
        togglePlayback();
      } else if (button === previous) {
        jump(Math.ceil(destination ?? progress) - 1);
      } else if (button === next) {
        jump(Math.floor(destination ?? progress) + 1);
      } else if (button.hasAttribute("data-step")) {
        jump(Number(button.dataset.step));
      } else if (button.dataset.view) {
        pause();
        actions[button.dataset.view]();
        notifyView();
      } else if (button.dataset.feature) {
        pause();
        const id = Number(button.dataset.feature);
        select(id === selected ? 0 : id);
      }
    });

    scrubber.addEventListener("pointerdown", pause);
    scrubber.addEventListener("input", () => {
      pause();
      if (selected) select(0);
      drawProgress(scrubber.valueAsNumber);
    });

    scrubber.addEventListener("keydown", event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const current = destination ?? progress;
      const targets = {
        ArrowLeft: Math.ceil(current) - 1, ArrowDown: Math.ceil(current) - 1,
        ArrowRight: Math.floor(current) + 1, ArrowUp: Math.floor(current) + 1,
        Home: 0, End: last
      };
      if (!Object.hasOwn(targets, event.key)) return;
      event.preventDefault();
      jump(targets[event.key]);
    });

    reduceMotion.addEventListener("change", () => {
      const end = destination;
      pause();
      if (end !== null) drawProgress(end);
    });
    document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
    document.addEventListener("modeltourplay", event => { if (event.target !== figure) pause(); });

    canvas.addEventListener("keydown", event => {
      const keyMap = {
        ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down",
        "+": "in", "=": "in", "-": "out", Home: "reset"
      };
      const action = keyMap[event.key];
      if (!action || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      pause();
      actions[action]();
      notifyView();
    });

    canvas.addEventListener("pointerdown", event => {
      if (!renderer || !event.isPrimary || event.button !== 0) return;
      pause();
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
      notifyView();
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
      let initialized = false;
      const observer = new IntersectionObserver(entries => {
        if (!entries[entries.length - 1].isIntersecting) {
          pause();
        } else if (!initialized) {
          initialized = true;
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
