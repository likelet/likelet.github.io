(() => {
  const figure = document.querySelector('[data-cell-animation]');
  if (!figure) return;

  const image = figure.querySelector('img');
  const button = figure.querySelector('[data-animation-toggle]');
  const status = figure.querySelector('[role="status"]');
  const poster = image.src;
  const gif = figure.querySelector('[download]').href;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let visibility;

  function showAnimation(play) {
    status.hidden = true;
    image.src = play ? gif : poster;
    button.textContent = play ? 'Stop GIF' : 'Play GIF';
  }

  function cancelAutoplay() {
    visibility?.disconnect();
    visibility = null;
  }

  button.addEventListener('click', () => {
    cancelAutoplay();
    showAnimation(image.src !== gif);
  });
  image.addEventListener('error', () => {
    if (image.src !== gif) return;
    showAnimation(false);
    status.textContent = 'The animation could not load. Select Play GIF to retry.';
    status.hidden = false;
  });
  motion.addEventListener('change', event => {
    if (event.matches) {
      cancelAutoplay();
      showAnimation(false);
    }
  });
  button.hidden = false;
  if (motion.matches) return;
  if ('IntersectionObserver' in window) {
    visibility = new IntersectionObserver(entries => {
      if (!visibility || !entries.some(entry => entry.intersectionRatio >= 0.15)) return;
      cancelAutoplay();
      showAnimation(true);
    }, {threshold: 0.15});
    visibility.observe(image);
  } else {
    showAnimation(true);
  }
})();
