(() => {
  const search = document.getElementById("paper-search");
  const status = document.getElementById("paper-count");
  const years = [...document.querySelectorAll(".year-group")].map(section => ({
    section,
    yearLink: document.querySelector(`.pub-years a[href="#${section.id}"]`),
    papers: [...section.querySelectorAll(".pub-entry")].map(article => ({
      article,
      text: [section.querySelector("h2"), article.querySelector("h3"),
             article.querySelector(".publication-authors"), article.querySelector(".pub-cite")]
        .filter(Boolean).map(node => node.textContent).join(" ").toLowerCase()
    }))
  }));

  function filterPapers() {
    const words = search.value.trim().toLowerCase().split(/\s+/);
    let total = 0;
    for (const { section, yearLink, papers } of years) {
      let visible = 0;
      for (const { article, text } of papers) {
        const matches = words.every(word => text.includes(word));
        article.hidden = !matches;
        if (matches) visible++;
      }
      section.hidden = visible === 0;
      yearLink.hidden = visible === 0;
      total += visible;
    }
    status.textContent = total === 0 ? "No matching publications. Try another title or author."
      : total + (total === 1 ? " publication" : " publications");
  }

  document.querySelector("[data-search-control]").hidden = false;
  search.addEventListener("input", filterPapers);
  filterPapers();
})();
