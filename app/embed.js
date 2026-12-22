/* One-line embed for any website (WordPress, Wix, Webflow, plain HTML):
     <script src="https://YOUR-HOST/app/embed.js" data-height="1500"></script>
   Drops the calculator and chat bot into the page, in an iframe, where the script tag sits. */
(function () {
  var s = document.currentScript, src = s.src.replace(/embed\.js(\?.*)?$/, 'index.html');
  var f = document.createElement('iframe');
  f.src = src; f.title = 'Free TDSR Calculator Singapore'; f.loading = 'lazy';
  f.style.cssText = 'width:100%;border:0;border-radius:14px;height:' + (parseInt(s.getAttribute('data-height'), 10) || 1500) + 'px';
  s.parentNode.insertBefore(f, s);
})();
