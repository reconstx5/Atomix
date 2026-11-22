// Runs before the app's own scripts (a classic script, so it runs even when they can't). If they can't link because
// a phone's kept copy mixes two versions of Atomix ("Importing binding name … is not found"), the page would stay
// blank: recover.js drops the kept copy and loads once more from the server. Never while something plays.
(function () {
  function check(err) {
    import('/js/offline/recover.js')
      .then(function (m) {
        if (!m.isModuleMismatch(err)) return;
        var playing = Array.prototype.some.call(document.querySelectorAll('video, audio'), function (el) {
          return !el.paused && !el.ended;
        });
        return m.recoverShell(m.browserDeps(playing));
      })
      .catch(function () {});
  }
  window.addEventListener('error', function (e) {
    check(e.error || { message: e.message });
  });
  window.addEventListener('unhandledrejection', function (e) {
    check(e.reason);
  });
})();
