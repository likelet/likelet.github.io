(() => {
  const preference = window.matchMedia('(prefers-reduced-motion: reduce)');

  for (const figure of document.querySelectorAll('.cell-diagram')) {
    const svg = figure.querySelector('.tumor-schematic');
    const button = figure.querySelector('[data-motion-toggle]');

    function setPlayback(state) {
      svg.dataset.playback = state;
      button.textContent = state === 'playing' ? 'Pause animation' : 'Play animation';
    }

    function applyPreference() {
      setPlayback(preference.matches ? 'still' : 'playing');
    }

    button.addEventListener('click', () => {
      setPlayback(svg.dataset.playback === 'playing' ? 'paused' : 'playing');
    });
    preference.addEventListener('change', applyPreference);
    applyPreference();
    button.hidden = false;
  }
})();
