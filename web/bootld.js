// Removes the slow-connection pill (#bootLd). Loaded last in index.html, so every script above has run (bell, Feedback, sort menu exist).
// External file on purpose: the CSP (script-src 'self', no unsafe-inline) blocks inline scripts, so the inline removers never ran.
(function(){var b=document.getElementById("bootLd");if(b)b.remove()})();
