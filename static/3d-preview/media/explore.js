/* The page and its poster load independently of the optional 3D renderer. */
(() => {
  const rendererURL = new URL("renderer.js", document.currentScript.src).href;
  const groups = {
    tissue: [
      ["Tumor cells", "Closely packed cells form nests in this tissue cross-section. The darker profiles are nuclei."],
      ["Immune cells", "Smaller, rounded cells sit in the tissue between tumor cell nests."],
      ["Extracellular matrix", "Fibers run through the supporting tissue around the cell nests."]
    ],
    ecdna: [
      ["Chromosome", "The replicated chromosome has two chromatids joined at a centromere."],
      ["Circular ecDNA", "This schematic shows a DNA circle separate from the chromosome. The helix is enlarged for visibility."]
    ]
  };
  function make(tag, className, label) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (label) node.textContent = label;
    return node;
  }
  function attach(figure) {
    const kind = figure.dataset.scienceModel;
    const poster = figure.querySelector("[data-model-poster]");
    const open = figure.querySelector("[data-model-open]");
    if (!poster || !open || !groups[kind]) return;
    open.hidden = false;
    const stage = make("div", "model-stage");
    poster.before(stage);
    stage.append(poster);
    const tools = make("div", "model-tools");
    tools.hidden = true;
    const info = make("p", "model-instructions");
    const pick = make("div", "model-features");
    pick.setAttribute("role", "group");
    pick.setAttribute("aria-label", "Anatomical structures");
    const description = make("p", "model-description");
    description.setAttribute("aria-live", "polite");
    const action = make("div", "model-navigation");
    const rotateLeft = make("button", "", "Rotate left");
    const rotateRight = make("button", "", "Rotate right");
    const reset = make("button", "", "Reset view");
    [rotateLeft, rotateRight, reset].forEach(button => button.type = "button");
    action.append(rotateLeft, rotateRight, reset);
    tools.append(info, pick, description, action);
    (open.closest(".figure-action") || open).after(tools);
    let renderer, observer, canvas;
    const buttons = groups[kind].map(([label, text], i) => {
      const button = make("button", "", label);
      button.type = "button";
      button.setAttribute("aria-pressed", "false");
      button.onclick = () => {
        const selected = button.getAttribute("aria-pressed") !== "true";
        for (const other of buttons) other.setAttribute("aria-pressed","false");
        button.setAttribute("aria-pressed", String(selected));
        description.textContent = selected ? text : "";
        renderer?.focus(selected ? i + 1 : 0);
      };
      pick.append(button);
      return button;
    });
    const clear = () => {
      buttons.forEach(button=>button.setAttribute("aria-pressed", "false"));
      description.textContent="";
    };
    const cleanup = () => {
      observer?.disconnect();
      if (canvas) {
        canvas.onwebglcontextlost = null;
        canvas.remove();
      }
      renderer?.dispose();
      renderer=null;
      canvas=null;
      stage.classList.remove("model-live");
    };
    function usePoster() {
      cleanup();
      info.textContent="Explore the structures in this still illustration.";
      action.hidden=true;
      stage.classList.remove("model-live");
      open.textContent="Close details";
    }
    function close() {
      cleanup();
      clear();
      tools.hidden=true;
      open.setAttribute("aria-expanded","false");
      open.textContent="Explore in 3D";
    }
    function wireGestures(target) {
      let start=null, lastX=0, lastY=0, dragging=false;
      target.onpointerdown = e => {
        if (!e.isPrimary || e.button!==0) return;
        start=[e.clientX,e.clientY]; lastX=e.clientX; lastY=e.clientY; dragging=false;
      };
      target.onpointermove = e => {
        if (!start || !e.isPrimary) return;
        const dx=e.clientX-start[0],dy=e.clientY-start[1];
        if (!dragging) {
          if (Math.hypot(dx,dy)<4) return;
          if (e.pointerType==="touch" && Math.abs(dy)>Math.abs(dx)) {start=null;return;}
          dragging=true;target.setPointerCapture(e.pointerId);
        }
        const factor=3.6/Math.max(target.clientWidth,180);
        renderer?.rotate(-(e.clientX-lastX)*factor,(e.clientY-lastY)*factor);
        lastX=e.clientX;lastY=e.clientY;
      };
      target.onpointerup=target.onpointercancel=()=>{start=null;dragging=false;};
      target.onpointerleave=()=>{if(!dragging)start=null;};
      target.onkeydown=e=>{
        const step={ArrowLeft:[-.20,0],ArrowRight:[.20,0],ArrowUp:[0,.13],ArrowDown:[0,-.13]}[e.key];
        if (step) {e.preventDefault();renderer?.rotate(...step);}
        if(e.key==="Home"){e.preventDefault();reset.click();}
      };
    }
    rotateLeft.onclick=()=>renderer?.rotate(-.25,0);
    rotateRight.onclick=()=>renderer?.rotate(.25,0);
    reset.onclick=()=>{clear();renderer?.reset();};
    open.setAttribute("aria-expanded","false");
    open.addEventListener("click", async () => {
      if(!tools.hidden){close();return;}
      open.disabled=true;
      open.textContent="Opening model…";
      try {
        const {createRenderer}=await import(rendererURL);
        canvas=make("canvas","model-canvas");
        canvas.tabIndex=0;
        canvas.setAttribute("role","img");
        canvas.setAttribute("aria-label", kind==="tissue" ? "Interactive tumor tissue model. Use arrow keys to rotate." : "Interactive chromosome and circular DNA model. Use arrow keys to rotate.");
        stage.append(canvas);
        renderer=createRenderer(canvas,kind);
        stage.classList.add("model-live");
        wireGestures(canvas);
        observer=new ResizeObserver(()=>renderer?.render());
        observer.observe(stage);
        canvas.onwebglcontextlost=event=>{event.preventDefault();usePoster();};
        info.textContent="Drag horizontally or use the arrow keys to rotate. Select a structure to highlight it.";
        action.hidden=false;
        open.textContent="Close 3D";
      } catch {
        usePoster();
      } finally {
        tools.hidden=false;
        open.disabled=false;
        open.setAttribute("aria-expanded","true");
      }
    });
  }
  document.querySelectorAll("[data-science-model]").forEach(attach);
})();
