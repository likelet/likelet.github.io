(() => {
  const preference = window.matchMedia('(prefers-reduced-motion: reduce)');

  for (const figure of document.querySelectorAll('.cell-diagram')) {
    const svg = figure.querySelector('svg');
    const button = figure.querySelector('[data-motion-toggle]');
    let onScreen = !('IntersectionObserver' in window);
    let playback;

    function update() {
      svg.dataset.playback = playback === 'playing' && !onScreen ? 'paused' : playback;
      if (button) {
        button.textContent = playback === 'playing' ? 'Pause animation' : 'Play animation';
      }
    }

    function applyPreference() {
      playback = preference.matches ? 'still' : 'playing';
      update();
    }

    if (button) {
      button.hidden = false;
      button.addEventListener('click', () => {
        playback = playback === 'playing' ? 'paused' : 'playing';
        update();
      });
    }
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => {
        onScreen = entry.isIntersecting;
        update();
      }).observe(svg);
    }
    preference.addEventListener('change', applyPreference);
    applyPreference();
  }
})();
