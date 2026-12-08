// Match background compensation to the root scroller as tab content changes.
if (CSS.supports('animation-timeline', 'scroll(root block)')) {
    const root = document.documentElement;
    function updateBackgroundRange() {
        const range = Math.max(0, document.scrollingElement.scrollHeight - root.clientHeight);
        root.style.setProperty('--guest-scroll-range', range + 'px');
    }
    const backgroundObserver = new ResizeObserver(updateBackgroundRange);
    backgroundObserver.observe(document.body);
    window.addEventListener('resize', updateBackgroundRange);
    window.addEventListener('pageshow', updateBackgroundRange);
    updateBackgroundRange();
}
