/* Dentro · last script of the page (9-dic, QA M12). The page's CSP (script-src 'self') blocks inline scripts, so the
   "Loading the rest of Dentro… slow connection" note (index.html #bootLd) is removed from here: this file runs once every
   script above it has run (bell, Feedback, sort menu exist). The load event is a fallback. */
(function () {
  function done() { var b = document.getElementById("bootLd"); if (b) b.remove(); }
  done(); addEventListener("load", done);
})();
